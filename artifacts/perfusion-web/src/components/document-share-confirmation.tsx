import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type DocumentShareConfirmationProps = {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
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
}: DocumentShareConfirmationProps) {
  const sharedFiles = documents ?? [{ fileName: fileName ?? "", category: category ?? "" }];
  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) onCancel();
    }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Confirm document sharing</AlertDialogTitle>
          <AlertDialogDescription>
            {sharedFiles.length === 1 ? (
              <>You are about to share “{sharedFiles[0].fileName}” as “{sharedFiles[0].category}” with the other participant in this consultation.
                Please confirm that you selected the correct document before continuing.</>
            ) : (
              <>You are about to share all listed documents with the other participant in this consultation.
                Please confirm that you selected the correct documents before continuing.</>
            )}
          </AlertDialogDescription>
          {sharedFiles.length > 1 && (
            <ul className="max-h-60 space-y-2 overflow-y-auto text-sm">
              {sharedFiles.map((file, index) => (
                <li key={index} className="break-words">
                  “{file.fileName}” — {file.category}
                </li>
              ))}
            </ul>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button type="button" variant="outline">Cancel</Button>
          </AlertDialogCancel>
          <Button type="button" onClick={onConfirm}>Confirm and Share</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
