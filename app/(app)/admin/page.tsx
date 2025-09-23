"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Pending = {
  id: string;
  email: string | null;
  kyc: "unverified" | "pending" | "verified";
  full_name: string | null;
  phone: string | null;
  created_at: string;
};

export default function AdminPage() {
  const [email, setEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [pending, setPending] = useState<Pending[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // manual target
  const [targetId, setTargetId] = useState("");

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setEmail(user.email ?? null);

      const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
        .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
      const ok = !!user.email && ADMIN_EMAILS.includes(user.email.toLowerCase());
      setIsAdmin(ok);

      if (ok) {
        await loadPending();
      }
    })();
  }, []);

  async function loadPending() {
    setLoading(true);
    setMsg(null);
    try {
      const { data, error } = await supabase.rpc("admin_list_pending_kyc");
      if (error) throw error;
      setPending((data ?? []) as Pending[]);
    } catch (e: any) {
      setMsg(e.message ?? "Failed to load pending KYC");
    } finally {
      setLoading(false);
    }
  }

  async function setKyc(userId: string, status: "verified"|"pending"|"unverified") {
    setMsg(null);
    try {
      const { error } = await supabase.rpc("admin_set_kyc", {
        p_user: userId,
        p_status: status
      });
      if (error) throw error;
      setMsg(`KYC set to ${status} for ${userId}`);
      await loadPending();
    } catch (e: any) {
      setMsg(e.message ?? "Failed to update KYC");
    }
  }

  if (!email) {
    return (
      <div className="p-6 bg-white rounded-2xl shadow">
        <p>Please <a href="/sign-in" className="text-cyan-700 underline">sign in</a> first.</p>
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-xl font-semibold mb-2">Admin</h1>
        <p className="text-red-600">You are signed in as {email}, but not listed as admin.</p>
        <p className="text-sm text-gray-600 mt-2">
          Add your email to <code>NEXT_PUBLIC_ADMIN_EMAILS</code> in <code>.env.local</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-2xl font-semibold text-black">Admin</h1>
        <p className="text-gray-700 mt-2">Signed in as {email}</p>
      </div>

      {/* Submitted KYC list */}
      <div className="p-6 bg-white rounded-2xl shadow">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-black">Submitted KYC (Pending)</h2>
          <button
            onClick={loadPending}
            disabled={loading}
            className="rounded-lg border px-3 py-1.5 text-sm text-gray-600"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
        </div>

        {msg && <p className="mt-3 text-sm text-gray-700">{msg}</p>}

        {pending.length === 0 ? (
          <p className="text-sm text-gray-600 mt-3">No pending KYCs.</p>
        ) : (
          <div className="overflow-x-auto mt-3">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-gray-600">
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2 pr-4">Email</th>
                  <th className="py-2 pr-4">Phone</th>
                  <th className="py-2 pr-4">Submitted</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {pending.map(u => (
                  <tr key={u.id} className="border-t text-gray-600">
                    <td className="py-2 pr-4">
                      <div className="font-mono text-xs">{u.id}</div>
                      <div className="text-gray-700">{u.full_name ?? "-"}</div>
                    </td>
                    <td className="py-2 pr-4">{u.email ?? "-"}</td>
                    <td className="py-2 pr-4">{u.phone ?? "-"}</td>
                    <td className="py-2 pr-4">{new Date(u.created_at).toLocaleString()}</td>
                    <td className="py-2">
                      <div className="flex gap-2">
                        <button
                          onClick={() => setKyc(u.id, "verified")}
                          className="rounded-lg bg-cyan-600 text-white px-3 py-1.5"
                        >
                          Verify
                        </button>
                        <button
                          onClick={() => setKyc(u.id, "pending")}
                          className="rounded-lg border px-3 py-1.5"
                        >
                          Keep Pending
                        </button>
                        <button
                          onClick={() => setKyc(u.id, "unverified")}
                          className="rounded-lg border px-3 py-1.5"
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual KYC by User ID */}
      <div className="p-6 bg-white rounded-2xl shadow">
        <h2 className="text-xl font-semibold text-black">Manual KYC update</h2>
        <p className="text-sm text-gray-600 mt-1">Paste a user’s ID (they can copy it from their Profile page).</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            className="w-full sm:w-[420px] rounded-lg border px-3 py-2 text-gray-600"
            placeholder="UUID like 1a2b-…"
            value={targetId}
            onChange={(e)=>setTargetId(e.target.value)}
          />
          <button onClick={()=>setKyc(targetId, "verified")} className="rounded-lg bg-cyan-600 text-white px-4 py-2">
            Verify KYC
          </button>
          <button onClick={()=>setKyc(targetId, "pending")} className="rounded-lg border px-4 py-2 text-gray-600">
            Set Pending
          </button>
          <button onClick={()=>setKyc(targetId, "unverified")} className="rounded-lg border px-4 py-2 text-gray-600">
            Set Unverified
          </button>
        </div>
      </div>
    </div>
  );
}
