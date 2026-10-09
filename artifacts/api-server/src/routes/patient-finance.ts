import { Router, type IRouter } from "express";
import {
  GetPatientPricingQuoteQueryParams, GetPatientPricingQuoteResponse,
  CreatePatientPricingActionBody, CreatePatientInvoiceEventBody,
} from "@workspace/api-zod";
import { isAuthenticated, isAdmin } from "../auth";
import { getPool } from "../db";
import { PatientFoundationError, resolvePatientHospitalScope } from "../services/patient-access";
import { requireActiveRegistry } from "../services/patient-registry";
import { classifyPatientConsultation } from "../services/patient-consultation-classification";
import { createPricingAction, listPricingActions, resolvePatientPrice, requireFinancialAdmin } from "../services/patient-pricing";
import { createInvoiceEvent, getPatientInvoice } from "../services/patient-invoices";
import { retryPendingPatientBilling } from "../services/patient-billing-calculation";

const router: IRouter = Router();
router.post("/admin/patient-invoices/:bookingId/calculate", isAdmin, async (req: any, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(await retryPendingPatientBilling(req.user.id, req.params.bookingId));
});
router.use(["/patients/pricing-quote", "/admin/patient-pricing", "/admin/patient-invoices"], (_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store"); next();
});
router.get("/patients/pricing-quote", isAuthenticated, async (req: any, res) => {
  const query = GetPatientPricingQuoteQueryParams.parse(req.query);
  const scope = await resolvePatientHospitalScope(req.user.id, query.hospitalAccountId);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await requireActiveRegistry(scope, client);
    if (query.patientId && !(await client.query("SELECT id FROM patients WHERE id = $1 AND hospital_account_id = $2", [query.patientId, scope.hospitalAccountId])).rows[0]) {
      throw new PatientFoundationError(404, "PATIENT_NOT_FOUND", "Patient not found in this hospital.");
    }
    const decision = await classifyPatientConsultation(scope, query.patientId ?? null, query.consultantId, query.appointmentSlot, client);
    const price = await resolvePatientPrice(scope, query.consultantId, query.patientId ?? null,
      decision.consultationCategory, decision.classificationScheduledStart, client);
    await client.query("COMMIT");
    res.json(GetPatientPricingQuoteResponse.parse(price.quote));
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
});
router.get("/admin/patient-pricing/actions", isAdmin, async (req: any, res) => {
  res.json(await listPricingActions(req.user.id));
});
router.get("/admin/patient-pricing/targets", isAdmin, async (req: any, res) => {
  const client = await getPool().connect();
  try {
    await requireFinancialAdmin(req.user.id, client);
    const hospitals = (await client.query("SELECT id, COALESCE(NULLIF(hospital_name, ''), 'Hospital account ' || id) AS name FROM users WHERE role = 'care_seeker' ORDER BY hospital_name, id")).rows;
    const consultants = (await client.query("SELECT id, name FROM consultants ORDER BY name, id")).rows;
    res.json({ hospitals, consultants });
  } finally { client.release(); }
});
router.post("/admin/patient-pricing/actions", isAdmin, async (req: any, res) => {
  res.status(201).json(await createPricingAction(req.user.id, CreatePatientPricingActionBody.parse(req.body)));
});
router.get("/admin/patient-invoices/:bookingId", isAdmin, async (req: any, res) => {
  res.json(await getPatientInvoice(req.user.id, req.params.bookingId));
});
router.post("/admin/patient-invoices/:bookingId/events", isAdmin, async (req: any, res) => {
  res.status(201).json(await createInvoiceEvent(req.user.id, req.params.bookingId, CreatePatientInvoiceEventBody.parse(req.body)));
});
router.use((error: any, _req: any, res: any, next: any) => {
  if (error instanceof PatientFoundationError) return res.status(error.status).json({ code: error.code, message: error.message });
  if (error?.name === "ZodError") return res.status(400).json({ message: "Invalid financial request.", details: error.issues });
  return next(error);
});
export default router;
