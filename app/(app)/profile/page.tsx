"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Profile = {
  id: string;
  full_name: string | null;
  phone: string | null;
  country: string | null;
  kyc: "unverified" | "pending" | "verified";
};

export default function ProfilePage() {
  const [userId, setUserId] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { window.location.href = "/sign-in"; return; }
      setUserId(user.id);
      setEmail(user.email ?? "");

      const { data } = await supabase.from("profiles")
        .select("id, full_name, phone, country, kyc")
        .eq("id", user.id).single();
      setProfile(data as Profile);
    })();
  }, []);

  async function submitKyc() {
    if (!userId) return;
    const { error } = await supabase
      .from("profiles")
      .update({ kyc: "pending" })
      .eq("id", userId);
    if (error) { setMsg(error.message); return; }
    setMsg("KYC submitted (pending). Ask admin to verify.");
    setProfile(p => p ? { ...p, kyc: "pending" } : p);
  }

  if (!profile) return null;

  return (
    <div className="space-y-4">
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-2xl font-semibold text-black">Profile</h1>
        <p className="text-gray-700 mt-2">Email: {email}</p>
        <p className="text-gray-700">User ID: <code className="text-xs">{userId}</code></p>
        <div className="mt-4 flex items-center gap-2">
          <span className="text-sm text-gray-600">KYC status:</span>
          <span className="text-sm font-semibold capitalize text-black">{profile.kyc}</span>
          {profile.kyc === "unverified" && (
            <button onClick={submitKyc} className="ml-4 rounded-lg bg-cyan-600 text-white px-3 py-1.5">
              Submit KYC
            </button>
          )}
        </div>
        {msg && <p className="mt-3 text-sm text-gray-700">{msg}</p>}
      </div>
    </div>
  );
}
