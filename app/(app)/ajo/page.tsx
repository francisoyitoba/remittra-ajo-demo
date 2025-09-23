"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Group = {
  id: string; owner_id: string; title: string;
  contribution_amount: number; frequency: "daily"|"weekly";
  start_date: string;
  deleted_at: string | null;
  started?: boolean;
};

type Member = {
  group_id: string;
  user_id: string;
  position: number;
};

export default function AjoPage() {
  const [userId, setUserId] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [kyc, setKyc] = useState<"unverified" | "pending" | "verified">("unverified");

  const [myGroups, setMyGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // create form
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("5000");
  const [frequency, setFrequency] = useState<"daily" | "weekly">("weekly");
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [inviteEmails, setInviteEmails] = useState("");

  // join form
  const [joinId, setJoinId] = useState("");

  const router = useRouter();

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace("/sign-in"); return; }
      setUserId(user.id);
      setEmail(user.email ?? "");

      const { data: prof } = await supabase
        .from("profiles")
        .select("kyc")
        .eq("id", user.id)
        .single();
      setKyc((prof?.kyc ?? "unverified") as any);

      // load my groups: find my membership rows, then fetch groups by ids
      const { data: mems } = await supabase
        .from("ajo_members")
        .select("group_id, user_id, position")
        .eq("user_id", user.id)
        .order("joined_at", { ascending: false });

      const groupIds = (mems ?? []).map(m => m.group_id);
      if (groupIds.length) {
        const { data: groups } = await supabase
          .from("ajo_groups")
          .select("id, owner_id, title, contribution_amount, frequency, start_date, deleted_at")
          .in("id", groupIds);
        setMyGroups((groups ?? []) as Group[]);
      } else {
        setMyGroups([]);
      }
    })();
  }, [router]);

  const verified = kyc === "verified";
  const canJoinOrCreate = verified;

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!canJoinOrCreate) { setMsg("KYC not verified."); return; }
    setLoading(true);
    try {
      const amt = Number(amount);
      if (!title || !amt || amt <= 0) throw new Error("Enter valid title and amount");
      const emails = inviteEmails
        .split(",")
        .map(e => e.trim())
        .filter(Boolean);

      const { data, error } = await supabase.rpc("ajo_create", {
        p_title: title,
        p_amount: amt,
        p_frequency: frequency,
        p_start: startDate,
        p_member_emails: emails
      });
      if (error) throw error;
      router.push(`/ajo/${data}`);
    } catch (e: any) {
      setMsg(e.message ?? "Failed to create group");
    } finally {
      setLoading(false);
    }
  }

  async function joinGroup(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!canJoinOrCreate) { setMsg("KYC not verified."); return; }
    setLoading(true);
    try {
      if (!joinId) throw new Error("Enter a group ID");
      const { error } = await supabase.rpc("ajo_join", { p_group: joinId });
      if (error) throw error;
      setMsg("Joined group.");
      router.push(`/ajo/${joinId}`);
    } catch (e: any) {
      setMsg(e.message ?? "Failed to join");
    } finally {
      setLoading(false);
    }
  }

  const sortedGroups = useMemo(
    () => [...myGroups].sort((a, b) => a.title.localeCompare(b.title)),
    [myGroups]
  );

  return (
    <div className="space-y-6">
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-2xl font-semibold text-black">Ajo</h1>
        <p className="text-gray-700 mt-2">Signed in as {email}</p>
        <p className="text-sm text-gray-600">KYC status: <span className="font-medium">{kyc}</span></p>
        {!verified && (
          <p className="mt-2 text-sm text-amber-700">
            You must be <b>verified</b> to create or join a group. Use Profile → Submit KYC and have Admin verify you.
          </p>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Create */}
        <form onSubmit={createGroup} className="p-6 bg-white rounded-2xl shadow space-y-3">
          <h2 className="text-xl font-semibold text-black">Create Ajo</h2>
          <input className="w-full rounded-lg border px-3 py-2 text-gray-600" placeholder="Group title"
                 value={title} onChange={e=>setTitle(e.target.value)} />
          <div className="flex gap-2">
            <input className="w-1/2 rounded-lg border px-3 py-2 text-gray-600" placeholder="Contribution amount (NGN)"
                   type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)} />
            <select className="w-1/2 rounded-lg border px-3 py-2 text-gray-600"
                    value={frequency} onChange={e=>setFrequency(e.target.value as any)}>
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
            </select>
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Start date</label>
            <input className="w-full rounded-lg border px-3 py-2 text-gray-600" type="date"
                   value={startDate} onChange={e=>setStartDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm text-gray-600 mb-1">Invite emails (optional, comma separated)</label>
            <input className="w-full rounded-lg border px-3 py-2 text-gray-600"
                   placeholder="one@example.com, two@example.com"
                   value={inviteEmails} onChange={e=>setInviteEmails(e.target.value)} />
          </div>
          <button disabled={loading || !verified}
                  className="rounded-lg bg-cyan-600 text-white px-4 py-2 disabled:opacity-60">
            {loading ? "Creating..." : "Create group"}
          </button>
          {msg && <p className="text-sm text-gray-700 mt-2">{msg}</p>}
        </form>

        {/* Join */}
        <form onSubmit={joinGroup} className="p-6 bg-white rounded-2xl shadow space-y-3">
          <h2 className="text-xl font-semibold text-black">Join Ajo</h2>
          <input className="w-full rounded-lg border px-3 py-2 text-gray-600" placeholder="Group ID (UUID)"
                 value={joinId} onChange={e=>setJoinId(e.target.value)} />
          <button disabled={loading || !verified}
                  className="rounded-lg bg-gray-900 text-white px-4 py-2 disabled:opacity-60">
            {loading ? "Joining..." : "Join group"}
          </button>
          <p className="text-sm text-gray-600">
            Ask the group owner for the Group ID (or copy it from your own groups).
          </p>
          {msg && <p className="text-sm text-gray-700 mt-2">{msg}</p>}
        </form>
      </div>

      {/* My groups */}
      <div className="p-6 bg-white rounded-2xl shadow">
        <h2 className="text-xl font-semibold mb-3 text-black">My Groups</h2>
        {sortedGroups.length === 0 ? (
      <p className="text-sm text-gray-600">You’re not in any groups yet.</p>
    ) : (
      <ul className="space-y-2">
        {sortedGroups.map(g => {
        const deleted = !!g.deleted_at;
        return (
          <li key={g.id} className="flex items-center justify-between border rounded-xl p-3 text-gray-600">
            <div>
              {deleted ? (
            <span className="font-medium line-through">{g.title}</span>
          ) : (
            <Link href={`/ajo/${g.id}`} className="font-medium underline">{g.title}</Link>
          )}
              <div className="text-sm text-gray-600">
                {g.frequency} • NGN {Number(g.contribution_amount).toLocaleString()} • starts {g.start_date}
              </div>
              <div className="text-xs text-gray-500">
                ID: {g.id} {deleted && <span className="ml-2 text-rose-600">Group deleted by owner/admin</span>}
              </div>
            </div>
            {!deleted && (
            <Link href={`/ajo/${g.id}`} className="rounded-lg border px-3 py-1.5">Open</Link>
          )}
          </li>
        );
      })}
      </ul>
    )}
      </div>
    </div>
  );
}
