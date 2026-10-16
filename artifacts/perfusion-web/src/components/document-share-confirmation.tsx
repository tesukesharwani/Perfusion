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

interface DocumentShareConfirmationProps {
  open: boolean;
  fileName: string;
  category: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DocumentShareConfirmation({
  open,
  fileName,
  category,
  onCancel,
  onConfirm,
}: DocumentShareConfirmationProps) {
  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) onCancel();
    }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Confirm document sharing</AlertDialogTitle>
          <AlertDialogDescription>
            You are about to share “{fileName}” as “{category}” with the other participant in this consultation.
            Please confirm that you selected the correct document before continuing.
          </AlertDialogDescription>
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
