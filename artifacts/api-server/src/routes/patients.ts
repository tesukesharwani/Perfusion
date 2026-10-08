import { Router, type IRouter } from "express";
import {
  GetPatientRegistryContextQueryParams, GetPatientRegistryContextResponse,
  SearchHospitalPatientsQueryParams, SearchHospitalPatientsResponse,
  GetHospitalPatientParams, GetHospitalPatientQueryParams, GetHospitalPatientResponse,
  SetHospitalPatientCityParams, SetHospitalPatientCityBody, SetHospitalPatientCityResponse,
  ListHospitalPatientDirectoryQueryParams, ListHospitalPatientDirectoryResponse,
  ListHospitalPatientConsultationsParams, ListHospitalPatientConsultationsQueryParams,
  ListHospitalPatientConsultationsResponse,
} from "@workspace/api-zod";
import { isAuthenticated, isAdmin } from "../auth";
import { PatientFoundationError, resolvePatientHospitalScope } from "../services/patient-access";
import { getPatient, searchPatients } from "../services/patients";
import { registryContextForActor, requireActiveRegistry, setVerifiedHospitalCity } from "../services/patient-registry";
import { listPatientDirectory, listPatientConsultations } from "../services/patient-history";

const router: IRouter = Router();
router.use(["/patients", "/admin/users/:userId/patient-city"], (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });

router.get("/patients/context", isAuthenticated, async (req: any, res): Promise<void> => {
  const query = GetPatientRegistryContextQueryParams.parse(req.query);
  res.json(GetPatientRegistryContextResponse.parse(await registryContextForActor(req.user.id, query.hospitalAccountId)));
});
router.get("/patients", isAuthenticated, async (req: any, res): Promise<void> => {
  const query = SearchHospitalPatientsQueryParams.parse(req.query);
  const scope = await resolvePatientHospitalScope(req.user.id, query.hospitalAccountId);
  await requireActiveRegistry(scope);
  res.json(SearchHospitalPatientsResponse.parse(await searchPatients(scope, query.q || "")));
});
router.get("/patients/directory", isAuthenticated, async (req: any, res): Promise<void> => {
  const query = ListHospitalPatientDirectoryQueryParams.parse(req.query);
  const scope = await resolvePatientHospitalScope(req.user.id, query.hospitalAccountId);
  res.json(ListHospitalPatientDirectoryResponse.parse(await listPatientDirectory(scope, query.q, query.cursor)));
});
router.get("/patients/:patientId/consultations", isAuthenticated, async (req: any, res): Promise<void> => {
  const { patientId } = ListHospitalPatientConsultationsParams.parse(req.params);
  const query = ListHospitalPatientConsultationsQueryParams.parse(req.query);
  const scope = await resolvePatientHospitalScope(req.user.id, query.hospitalAccountId);
  res.json(ListHospitalPatientConsultationsResponse.parse(await listPatientConsultations(scope, patientId, query.cursor)));
});
router.get("/patients/:patientId", isAuthenticated, async (req: any, res): Promise<void> => {
  const { patientId } = GetHospitalPatientParams.parse(req.params);
  const query = GetHospitalPatientQueryParams.parse(req.query);
  const scope = await resolvePatientHospitalScope(req.user.id, query.hospitalAccountId);
  await requireActiveRegistry(scope);
  res.json(GetHospitalPatientResponse.parse(await getPatient(scope, patientId)));
});
router.put("/admin/users/:userId/patient-city", isAdmin, async (req: any, res): Promise<void> => {
  const { userId } = SetHospitalPatientCityParams.parse(req.params);
  const { hospitalCity } = SetHospitalPatientCityBody.parse(req.body);
  res.json(SetHospitalPatientCityResponse.parse(await setVerifiedHospitalCity(req.user.id, userId, hospitalCity)));
});
router.use((error: any, req: any, res: any, next: any) => {
  if (error instanceof PatientFoundationError) {
    res.status(error.status).json({ code: error.code, message: error.message });
  } else if (error?.name === "ZodError") {
    res.status(400).json({ message: "Invalid patient request." });
  } else {
    req.log.error({ err: error }, "Patient registry request failed");
    next(error);
  }
});
export default router;
