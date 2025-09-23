"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useParams } from "next/navigation";

type Group = {
  id: string; owner_id: string; title: string;
  contribution_amount: number; frequency: "daily" | "weekly";
  start_date: string; started: boolean;
};

type Member = {
  group_id: string;
  user_id: string;
  position: number;
};

type Cycle = {
  id: string;
  group_id: string;
  cycle_number: number;
  payout_user_id: string;
  paid_out: boolean;
};

type Ledger = {
  id: string;
  user_id: string;
  user_email: string | null;
  movement: "contribution" | "payout" | string;
  amount: number;
  cycle_number: number;
  created_at: string;
};

type MemberWithEmail = {
  user_id: string;
  user_email: string | null;
  member_position: number;
};

export default function GroupDetailPage() {
  const params = useParams<{ id: string }>();
  const groupId = typeof params?.id === "string" ? params.id : "";

  const [userId, setUserId] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [kyc, setKyc] = useState<"unverified" | "pending" | "verified">("unverified");
  const [isAdmin, setIsAdmin] = useState(false);

  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<MemberWithEmail[]>([]);
  const [openCycle, setOpenCycle] = useState<Cycle | null>(null);
  const [ledger, setLedger] = useState<Ledger[]>([]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setMsg(null);
      try {
        // session
        const { data: { user }, error: userErr } = await supabase.auth.getUser();
        if (userErr) throw userErr;
        if (!user) {
          setMsg("Not signed in");
          setLoading(false);
          return;
        }
        setUserId(user.id);
        setEmail(user.email ?? "");

        const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
          .split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
        setIsAdmin(!!user.email && ADMIN_EMAILS.includes(user.email.toLowerCase()));

        // profile / KYC
        const { data: prof, error: profErr } = await supabase
          .from("profiles").select("kyc").eq("id", user.id).single();
        if (profErr) throw profErr;
        setKyc((prof?.kyc ?? "unverified") as any);

        // load everything
        await loadAll();
      } catch (e: any) {
        setMsg(e.message ?? "Failed to load group");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  async function loadAll() {
    if (!groupId) {
      setMsg("Invalid group ID");
      return;
    }

    // --- Group
    const gRes = await supabase
      .from("ajo_groups")
      .select("id, owner_id, title, contribution_amount, frequency, start_date, started")
      .eq("id", groupId)
      .limit(1);

    if (gRes.error) {
      setMsg(`Cannot read group (RLS or missing): ${gRes.error.message}`);
      setGroup(null);
      return;
    }
    const gRow = (gRes.data ?? [])[0] as Group | undefined;
    if (!gRow) {
      setMsg("Group not found or you do not have access.");
      setGroup(null);
      return;
    }
    setGroup(gRow);

    // --- Members
const { data: mems, error: memErr } = await supabase
  .rpc("ajo_members_with_emails", { p_group: groupId });
    if (memErr) {
      setMsg(`Cannot read members: ${memErr.message}`);
      setMembers([]);
    } else {
      setMembers((mems ?? []) as MemberWithEmail[]);
    }

    // --- Open Cycle (first unpaid)
    const cRes = await supabase
      .from("ajo_cycles")
      .select("id, group_id, cycle_number, payout_user_id, paid_out")
      .eq("group_id", groupId)
      .eq("paid_out", false)
      .order("cycle_number", { ascending: true })
      .limit(1);

    if (cRes.error) {
      // don't hard-fail; just show no open cycle
      setOpenCycle(null);
    } else {
      setOpenCycle((cRes.data && cRes.data[0]) ? (cRes.data[0] as Cycle) : null);
    }

    // --- Ledger
    const lRes = await supabase
    .from("ajo_ledger")
    .select(`
        id,
        user_id,
        movement,
        amount,
        cycle_number,
        created_at,
        profiles!inner(email)
    `)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(50);

    const { data: ledgerRows, error: ledgerErr } = await supabase
    .rpc("ajo_ledger_with_emails", { p_group: groupId });

    if (ledgerErr) {
        setMsg(prev => prev ?? `Cannot read ledger: ${ledgerErr.message}`);
        setLedger([]);
    } else {
        setLedger(((ledgerRows ?? []) as unknown) as Ledger[]);
    }
  }

  const iAmMember = useMemo(
    () => members.some(m => m.user_id === userId),
    [members, userId]
  );

  const hasStarted = group?.started ?? false;

  const iAmOwner = group?.owner_id === userId;

  const paidUserIds = useMemo(() => {
    if (!openCycle) return new Set<string>();
    return new Set(
        ledger
        .filter(l => l.cycle_number === openCycle.cycle_number && l.movement === "contribution")
        .map(l => l.user_id)
    );
  }, [ledger, openCycle]);

  const [now, setNow] = useState<number>(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

const nextDue = useMemo(() => {
  if (!group || !openCycle) return null;
  const base = new Date(group.start_date + "T00:00:00Z");
  const add = group.frequency === "weekly" ? 7 : 1;
  const due = new Date(base);
  due.setUTCDate(base.getUTCDate() + add * (openCycle.cycle_number - 1));
  return due;
}, [group, openCycle]);

const [submitting, setSubmitting] = useState(false);

function fmtCountdown(to: Date) {
  const diff = to.getTime() - now;
  if (diff <= 0) return "due now";
  const s = Math.floor(diff/1000);
  const d = Math.floor(s/86400), h = Math.floor((s%86400)/3600), m = Math.floor((s%3600)/60), sec = s%60;
  return `${d}d ${h}h ${m}m ${sec}s`;
}
  
  async function startAjo() {
    setMsg(null);
    try {
        const { error } = await supabase.rpc("ajo_start", { p_group: groupId });
        if (error) throw error;
        setMsg("Ajo started. Membership locked.");
        await loadAll();
    } catch (e: any) {
        setMsg(e.message ?? "Failed to start");
    }
  }

  async function contribute() {
  if (submitting) return;
  setSubmitting(true);
  setMsg(null);
  try {
    const { error } = await supabase.rpc("ajo_contribute", { p_group: groupId });
    if (error) throw error;
    setMsg("Contribution successful.");
    await loadAll();
  } catch (e: any) {
    setMsg(e.message ?? "Contribution failed");
  } finally {
    setSubmitting(false);
  }
}

  async function adminAdvance() {
    setMsg(null);
    try {
      const { error } = await supabase.rpc("admin_advance_cycle", { p_group: groupId });
      if (error) throw error;
      setMsg("Cycle advanced.");
      await loadAll();
    } catch (e: any) {
      setMsg(e.message ?? "Advance failed");
    }
  }

  // --- Render states
  if (loading) {
    return (
      <div className="p-6 bg-white rounded-2xl shadow">
        <p>Loading group…</p>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-xl font-semibold mb-2">Ajo Group</h1>
        <p className="text-sm text-gray-700">
          {msg ?? "Group not found or you don’t have access. You must be the owner or a member."}
        </p>
        <p className="text-sm text-gray-500 mt-2">Tip: Ensure you created the group with this account, or joined it.</p>
      </div>
    );
  }

  const payoutNowUserId = openCycle?.payout_user_id ?? null;

  return (
    <div className="space-y-6">
      <div className="p-6 bg-white rounded-2xl shadow">
        <h1 className="text-2xl font-semibold flex items-center gap-2 text-black">
            {group.title}
            <span className={`text-xs rounded px-2 py-0.5 ${hasStarted ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                {hasStarted ? "Started" : "Not started"}
            </span>
        </h1>
        <p className="text-gray-700 mt-1">
            Contribution: NGN {Number(group.contribution_amount).toLocaleString()} • {group.frequency} • starts {group.start_date}
        </p>
        <p className="text-sm text-gray-600">
            Group ID: <span className="font-mono">{group.id}</span>
            <button
            onClick={() => navigator.clipboard.writeText(group.id)}
            className="ml-2 rounded border px-2 py-0.5 text-xs">
                Copy ID
            </button>
        </p>

        <div className="mt-4">
          <h3 className="font-semibold text-black">Members (rotation order)</h3>
          {members.length === 0 ? (
          <p className="text-sm text-gray-600 mt-2">
            No members visible. If you’re not in this group, RLS will hide members.
          </p>
          ) : (
          <ol className="mt-2 list-decimal ml-5 space-y-1 text-gray-600">
            {members.map((m) => {
            const isOwnerOfGroup = m.user_id === group.owner_id;
            const isPayoutNow = openCycle?.payout_user_id === m.user_id;
            const hasPaid = paidUserIds.has(m.user_id);
            
            return (
              <li key={m.user_id} className="text-sm flex items-center gap-2">
                <span>{m.user_email ?? m.user_id.slice(0,8) + "…"}</span>
                
                {isOwnerOfGroup && (
                <span className="text-xs rounded bg-gray-200 text-gray-800 px-2 py-0.5">Owner</span>
                )}
                
                {isPayoutNow && (
                <span className="text-xs rounded bg-cyan-600 text-white px-2 py-0.5">
                  Payout: Cycle {openCycle!.cycle_number}
                </span>
                )}
                
                {hasStarted && (
                <span
                  className={`text-xs rounded px-2 py-0.5 ${
                    hasPaid ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"
                  }`}
                  >
                  {hasPaid ? "Paid" : "Pending"}
                </span>
                )}
                
                {/* Remove (owner/admin only, not started) — disabled for owner */}
                {(!hasStarted && (iAmOwner || isAdmin)) && (
                <button
                  disabled={isOwnerOfGroup}
                  title={isOwnerOfGroup ? "Owner cannot be removed — delete group instead" : "Remove member"}
                  onClick={async () => {
                    setMsg(null);
                    const fn = iAmOwner ? "ajo_member_remove" : "admin_member_remove";
                    const { error } = await supabase.rpc(fn, { p_group: groupId, p_user: m.user_id });
                    if (error) setMsg(error.message);
                    else { setMsg("Member removed"); await loadAll(); }
                    }}
                  className={`ml-2 rounded border px-2 py-0.5 text-xs ${
                    isOwnerOfGroup ? "opacity-50 cursor-not-allowed" : ""
                  }`}
                  >
                  Remove
                </button>
                )}
              </li>
            );
            })}
          </ol>
        )}
        </div>

        {!hasStarted && iAmMember && (
        <div className="mt-4">
          <h4 className="font-semibold text-sm mb-2 text-black">Choose your payout position</h4>
          <div className="flex flex-wrap gap-2">
            {Array.from({length: members.length}).map((_, i) => {
          const pos = i + 1;
          const takenBy = members.find(m => m.member_position === pos)?.user_id;
          const mine = members.find(m => m.user_id === userId)?.member_position === pos;
          return (
            <button
              key={pos}
              disabled={!!takenBy && !mine}
              onClick={async () => {
                setMsg(null);
                const { error } = await supabase.rpc("ajo_choose_position", { p_group: groupId, p_position: pos });
                if (error) setMsg(error.message); else { setMsg(`Selected position ${pos}`); await loadAll(); }
              }}
              className={`rounded border px-3 py-1.5 text-sm ${mine ? "bg-gray-900 text-white" : ""} ${takenBy && !mine ? "opacity-50" : ""}`}
              >
              {pos}{mine ? " (yours)" : (takenBy ? "" : " (free)")}
            </button>
          );
          })}
          </div>
          <p className="text-xs text-gray-500 mt-1">All positions must be filled before/when starting. Any unchosen spots are auto-assigned on start.</p>
        </div>
        )}
        
        {hasStarted && nextDue && (
        <p className="text-sm text-gray-600 mt-2">
          Next contribution window target: {nextDue.toUTCString()} • {fmtCountdown(nextDue)}
        </p>
        )}


        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={contribute}
            disabled={submitting || !iAmMember || !hasStarted || kyc !== "verified"}
            className="rounded-lg bg-cyan-600 text-white px-4 py-2 disabled:opacity-60"
            >
            {submitting ? "Contributing…" : "Contribute this cycle"}
          </button>

          {iAmOwner && !hasStarted && (
            <button onClick={startAjo} className="rounded-lg border px-4 py-2 text-gray-600">
                Start Ajo (lock membership)
                </button>
            )}

            {!hasStarted && (iAmOwner || isAdmin) && (
              <button
                onClick={async () => {
                  setMsg(null);
                  const fn = iAmOwner ? "ajo_group_soft_delete" : "admin_group_soft_delete";
                  const { error } = await supabase.rpc(fn, { p_group: groupId });
                  if (error) setMsg(error.message);
                  else {
                    setMsg("Group deleted");
                    window.location.href = "/ajo";
                  }
                }}
                className="rounded-lg border px-4 py-2 text-gray-600"
                >
                Delete group
              </button>
            )}

          {isAdmin && hasStarted && (
            <button
              onClick={adminAdvance}
              className="rounded-lg border px-4 py-2 text-gray-600"
            >
              Admin: Advance cycle
            </button>
          )}
        </div>

        {msg && <p className="mt-3 text-sm text-gray-700">{msg}</p>}
      </div>

      <div className="p-6 bg-white rounded-2xl shadow">
        <h2 className="text-xl font-semibold mb-3 text-black">Ledger</h2>
        {ledger.length === 0 ? (
          <p className="text-sm text-gray-600">No activity yet or not visible.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-gray-600">
                  <th className="py-2 pr-4">Cycle</th>
                  <th className="py-2 pr-4">Movement</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">User</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map(row => (
                  <tr key={row.id} className="border-t text-gray-600">
                    <td className="py-2 pr-4">{row.cycle_number}</td>
                    <td className="py-2 pr-4 capitalize">{row.movement}</td>
                    <td className="py-2 pr-4">{Number(row.amount).toLocaleString()}</td>
                    <td className="py-2 pr-4 font-mono">{row.user_email ?? row.user_id.slice(0, 8) + "…"}</td>
                    <td className="py-2">{new Date(row.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
