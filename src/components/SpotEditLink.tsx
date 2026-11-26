import { Link } from "@tanstack/react-router";
import { Pencil } from "lucide-react";
import { useSession } from "@/lib/client-auth";
import { Button } from "@/components/ui/button";

/** Quick "edit this spot" link shown only to admins and editors (display only — the server enforces access). */
export function SpotEditLink({ spotId }: { spotId: string }) {
  const { session } = useSession();
  const canEdit = !!session && (session.isAdmin || session.isEditor);
  if (!canEdit) return null;
  return (
    <Button asChild variant="outline" className="min-h-12 border-primary text-primary"><Link to="/admin/spots/$id" params={{ id: spotId }}>
      <Pencil className="h-4 w-4" />עריכת המסלול
    </Link></Button>
  );
}
