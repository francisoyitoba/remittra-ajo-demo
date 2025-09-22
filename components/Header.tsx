"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href;
  return (
    <Link
      href={href}
      className={`px-3 py-2 rounded-lg text-sm ${
        active ? "bg-gray-900 text-white" : "hover:bg-gray-100 text-gray-800"
      }`}
    >
      {children}
    </Link>
  );
}

export default function Header() {
  const [email, setEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setEmail(null); setIsAdmin(false); return; }
      setEmail(user.email ?? null);

      const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
        .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      setIsAdmin(!!user.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));
    })();
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/sign-in");
  }

  return (
    <header className="sticky top-0 z-40 w-full border-b bg-white/90 backdrop-blur">
      <div className="mx-auto max-w-5xl px-4 h-14 flex items-center gap-2">
        <Link href={email ? "/dashboard" : "/"} className="font-semibold">
          Ajo Demo
        </Link>

        {email && (
          <nav className="ml-4 hidden sm:flex items-center gap-1">
            <NavLink href="/dashboard">Dashboard</NavLink>
            <NavLink href="/wallet">Wallet</NavLink>
            <NavLink href="/ajo">Ajo</NavLink>
            <NavLink href="/profile">Profile</NavLink>
            {isAdmin && <NavLink href="/admin">Admin</NavLink>}
          </nav>
        )}

        <div className="ml-auto flex items-center gap-2">
          {email ? (
            <>
              <span className="hidden sm:inline text-sm text-gray-600">{email}</span>
              <button
                onClick={signOut}
                className="px-3 py-2 rounded-lg bg-gray-900 text-white text-sm"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link href="/sign-in" className="px-3 py-2 rounded-lg bg-cyan-600 text-white text-sm">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
