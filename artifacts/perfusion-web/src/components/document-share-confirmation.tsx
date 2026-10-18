import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import "./document-share-confirmation.css";

type DocumentShareConfirmationProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  appearance?: "default" | "case-file";
} & (
  | { fileName: string; category: string; documents?: never }
  | { documents: ReadonlyArray<{ fileName: string; category: string }>; fileName?: never; category?: never }
);

export function DocumentShareConfirmation({
  open,
  fileName,
  category,
  documents,
  onCancel,
  onConfirm,
  appearance = "default",
}: DocumentShareConfirmationProps) {
  const sharedFiles = documents ?? [{ fileName: fileName ?? "", category: category ?? "" }];
  const themed = appearance === "case-file";
  // Share the exact content and handlers; only the opted-in surface is different.
  const content = (
    <>
        <AlertDialogHeader className={themed ? "pf-document-share-body" : undefined}>
          <AlertDialogTitle className={themed ? "pf-document-share-title" : undefined}>Confirm document sharing</AlertDialogTitle>
          <AlertDialogDescription className={themed ? "pf-document-share-description" : undefined}>
            {sharedFiles.length === 1 ? (
              <>You are about to share “{sharedFiles[0].fileName}” as “{sharedFiles[0].category}” with the other participant in this consultation.
                Please confirm that you selected the correct document before continuing.</>
            ) : (
              <>You are about to share all listed documents with the other participant in this consultation.
                Please confirm that you selected the correct documents before continuing.</>
            )}
          </AlertDialogDescription>
          {sharedFiles.length > 1 && (
            <ul className={themed ? "pf-document-share-files" : "max-h-60 space-y-2 overflow-y-auto text-sm"}>
              {sharedFiles.map((file, index) => (
                <li key={index} className="break-words">
                  “{file.fileName}” — {file.category}
                </li>
              ))}
            </ul>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter className={themed ? "pf-document-share-actions" : undefined}>
          <AlertDialogCancel asChild>
            <Button type="button" variant="outline" className={themed ? "pf-document-share-cancel" : undefined}>Cancel</Button>
          </AlertDialogCancel>
          <Button type="button" onClick={onConfirm} className={themed ? "pf-document-share-confirm" : undefined}>Confirm and Share</Button>
        </AlertDialogFooter>
    </>
  );
  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) onCancel();
    }}>
      {themed ? (
        <AlertDialogPortal>
          <AlertDialogOverlay className="pf-document-share-backdrop" />
          <AlertDialogPrimitive.Content className="pf-document-share-dialog">
            {content}
          </AlertDialogPrimitive.Content>
        </AlertDialogPortal>
      ) : (
        <AlertDialogContent>{content}</AlertDialogContent>
      )}
    </AlertDialog>
  );
}
