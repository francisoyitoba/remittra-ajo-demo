"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";

export default function Dashboard() {
  const [email, setEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace("/sign-in"); return; }
      setEmail(user.email ?? null);

      const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
        .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      setIsAdmin(!!user.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));
    })();
  }, [router]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/sign-in");
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-6 shadow">
        <h1 className="text-2xl font-semibold text-black">Dashboard</h1>
        <p className="text-gray-700 mt-2">Signed in as <span className="font-medium">{email ?? "..."}</span></p>

        <div className="mt-6 flex flex-wrap gap-3">
          <a className="rounded-lg border px-4 py-2 text-black" href="/wallet">Wallet</a>
          <a className="rounded-lg border px-4 py-2 text-black" href="/ajo">Ajo</a>
          <a className="rounded-lg border px-4 py-2 text-black" href="/profile">Profile</a>
          {isAdmin && (
            <a className="rounded-lg bg-cyan-600 text-white px-4 py-2" href="/admin">Admin</a>
          )}
          <button onClick={signOut} className="ml-auto rounded-lg bg-gray-900 text-white px-4 py-2">
            Sign out
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-6 shadow">
        <p className="text-sm text-gray-600">
          Use the navigation links above to fund or withdraw from your wallet, manage KYC status, and participate in Ajo savings groups.
        </p>
      </div>
    </div>
  );
}
