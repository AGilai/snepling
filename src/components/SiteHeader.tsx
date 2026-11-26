import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { AccountLink } from "@/components/AccountLink";
import { Mountain, ShoppingBag, TriangleAlert, UserRound, Mail, BookOpen, Menu, X } from "lucide-react";

const links = [
  { to: "/alerts" as const, label: "התראות", icon: TriangleAlert },
  { to: "/shop" as const, label: "חנות", icon: ShoppingBag },
  { to: "/learn" as const, label: "קורסים", icon: BookOpen },
  { to: "/profile" as const, label: "אזור אישי", icon: UserRound },
  { to: "/contact" as const, label: "צור קשר", icon: Mail },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-[1000] border-b border-border bg-secondary text-secondary-foreground">
      <div className="mx-auto flex min-h-14 max-w-5xl flex-wrap items-center justify-between gap-2 px-4">
        <Link to="/" className="flex shrink-0 items-center gap-2 py-2">
          <Mountain className="h-6 w-6 text-accent" />
          <span className="font-display text-xl sm:text-2xl">סנפלינג ישראל</span>
        </Link>
        <div className="flex items-center gap-2"><AccountLink /><Button variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label={open ? "סגירת תפריט" : "פתיחת תפריט"} aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</Button></div>
      </div>
      {open && <nav id="site-menu" aria-label="ניווט ראשי" className="mx-auto grid max-w-5xl gap-1 border-t border-secondary-foreground/20 px-4 py-3 sm:grid-cols-3">{links.map(({to,label,icon:Icon}) => <Button asChild key={to} variant="ghost" className="min-h-12 justify-start" onClick={() => setOpen(false)}><Link to={to}><Icon />{label}</Link></Button>)}</nav>}
    </header>
  );
}
