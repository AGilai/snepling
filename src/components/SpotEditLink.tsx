import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { getSpotEditAccess } from "@/lib/spots.functions";
import { Button } from "@/components/ui/button";

/** Quick "edit this spot" link shown only to admins and editors (display only — the server enforces access). */
export function SpotEditLink({ spotId }: { spotId: string }) {
  const [canEdit, setCanEdit] = useState(false);
  const getAccess = useServerFn(getSpotEditAccess);
  useEffect(() => {
    let alive = true;
    let revision = 0;
    async function check() {
      const current = ++revision;
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      let allowed = false;
      if (uid) {
        try { allowed = (await getAccess()).canEdit; } catch { allowed = false; }
      }
      if (alive && current === revision) setCanEdit(allowed);
    }
    check();
    const { data: sub } = supabase.auth.onAuthStateChange(() => { setTimeout(check, 0); });
    window.addEventListener("focus", check);
    return () => { alive = false; sub.subscription.unsubscribe(); window.removeEventListener("focus", check); };
  }, [getAccess]);
  if (!canEdit) return null;
  return (
    <Button asChild variant="outline" className="min-h-12 border-primary text-primary"><Link to="/admin/spots/$id" params={{ id: spotId }}>
      <Pencil className="h-4 w-4" />עריכת המסלול
    </Link></Button>
  );
}
