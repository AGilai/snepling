ALTER TABLE public.spots ADD COLUMN IF NOT EXISTS published boolean NOT NULL DEFAULT true;
DROP POLICY IF EXISTS "Spots are publicly readable" ON public.spots;
CREATE POLICY "Published spots are public" ON public.spots FOR SELECT TO anon, authenticated
USING (published OR public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'editor'::app_role));