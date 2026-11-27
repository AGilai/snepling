import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { signOut } from "@/lib/auth.functions";
import { notifyAuthChanged } from "@/lib/client-auth";

/** Wraps any button (`trigger`) so that pressing it asks "log out?" first, then signs out and returns to the home page. */
export function SignOutButton({ trigger }: { trigger: ReactNode }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    try { await signOut(); } finally { notifyAuthChanged(); await nav({ to: "/", replace: true }); setBusy(false); }
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent dir="rtl">
        <AlertDialogHeader>
          <AlertDialogTitle>להתנתק מהאתר?</AlertDialogTitle>
          <AlertDialogDescription>כדי להוסיף הערות, תמונות או לנהל את האתר תצטרכו להתחבר שוב.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-0">
          <AlertDialogCancel className="min-h-11">ביטול, להישאר מחובר</AlertDialogCancel>
          <AlertDialogAction className="min-h-11" disabled={busy} onClick={logout}>כן, להתנתק</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
