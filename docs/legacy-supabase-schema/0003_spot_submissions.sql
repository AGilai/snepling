CREATE TABLE public.spot_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spot_id text NOT NULL,
  user_id uuid NOT NULL,
  author_name text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  image_url text,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spot_submissions_status_chk CHECK (status IN ('pending','approved','rejected'))
);
CREATE INDEX spot_submissions_spot_idx ON public.spot_submissions(spot_id, status);
GRANT SELECT ON public.spot_submissions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.spot_submissions TO authenticated;
GRANT ALL ON public.spot_submissions TO service_role;
ALTER TABLE public.spot_submissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Approved submissions are public" ON public.spot_submissions FOR SELECT TO anon, authenticated USING (status = 'approved');
CREATE POLICY "Users read own submissions" ON public.spot_submissions FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins read all submissions" ON public.spot_submissions FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Users create pending submissions" ON public.spot_submissions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND status = 'pending');
CREATE POLICY "Admins moderate submissions" ON public.spot_submissions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins delete submissions" ON public.spot_submissions FOR DELETE TO authenticated USING (public.has_role(auth.uid(),'admin'));