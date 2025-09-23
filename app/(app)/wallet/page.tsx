"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Tx = {
  id: string;
  type: "credit" | "debit";
  amount: number;
  description: string | null;
  created_at: string;
};

export default function WalletPage() {
  const [email, setEmail] = useState<string | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [fundAmt, setFundAmt] = useState<string>("5000");
  const [wdAmt, setWdAmt] = useState<string>("2000");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Load session + wallet + transactions
  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        window.location.href = "/sign-in";
        return;
      }
      setEmail(user.email ?? null);

      // fetch wallet balance
      const { data: w } = await supabase
        .from("wallets")
        .select("balance")
        .eq("user_id", user.id)
        .single();
      setBalance(w?.balance ?? 0);

      // fetch last 10 transactions
      const { data: t } = await supabase
        .from("transactions")
        .select("id, type, amount, description, created_at")
        .order("created_at", { ascending: false })
        .limit(10);
      setTxs(t ?? []);
    }
    load();
  }, []);

  async function refresh() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: w } = await supabase
      .from("wallets")
      .select("balance")
      .eq("user_id", user.id)
      .single();
    setBalance(w?.balance ?? 0);

    const { data: t } = await supabase
      .from("transactions")
      .select("id, type, amount, description, created_at")
      .order("created_at", { ascending: false })
      .limit(10);
    setTxs(t ?? []);
  }

  async function fund() {
    setMsg(null);
    setLoading(true);
    try {
      const amount = Number(fundAmt);
      if (!amount || amount <= 0) throw new Error("Enter a valid amount");
      const { error } = await supabase.rpc("wallet_credit", { p_amount: amount, p_desc: "Mock funding" });
      if (error) throw error;
      await refresh();
      setMsg("Wallet funded.");
    } catch (e: any) {
      setMsg(e.message ?? "Funding failed");
    } finally {
      setLoading(false);
    }
  }

  async function withdraw() {
    setMsg(null);
    setLoading(true);
    try {
      const amount = Number(wdAmt);
      if (!amount || amount <= 0) throw new Error("Enter a valid amount");
      const { error } = await supabase.rpc("wallet_debit", { p_amount: amount, p_desc: "Mock withdrawal" });
      if (error) throw error;
      await refresh();
      setMsg("Withdrawal successful.");
    } catch (e: any) {
      setMsg(e.message ?? "Withdrawal failed");
    } finally {
      setLoading(false);
    }
  }

  if (!email) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-white p-6 shadow">
        <h1 className="text-2xl font-semibold text-black">Wallet</h1>
        <p className="text-gray-700 mt-2">Signed in as {email}</p>

        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border p-4">
            <div className="text-sm text-gray-600">Balance (NGN)</div>
            <div className="text-3xl font-semibold mt-1 text-black">{balance?.toLocaleString() ?? "0"}</div>
          </div>

          <div className="rounded-xl border p-4">
            <div className="text-sm text-gray-600 mb-2">Fund</div>
            <div className="flex gap-2">
              <input
                className="w-full rounded-lg border px-3 py-2 text-gray-600"
                value={fundAmt}
                onChange={(e) => setFundAmt(e.target.value)}
                type="number"
                min="1"
              />
              <button
                onClick={fund}
                disabled={loading}
                className="rounded-lg bg-cyan-600 text-white px-4 py-2 disabled:opacity-60"
              >
                Fund
              </button>
            </div>
          </div>

          <div className="rounded-xl border p-4">
            <div className="text-sm text-gray-600 mb-2">Withdraw</div>
            <div className="flex gap-2">
              <input
                className="w-full rounded-lg border px-3 py-2 text-gray-600"
                value={wdAmt}
                onChange={(e) => setWdAmt(e.target.value)}
                type="number"
                min="1"
              />
              <button
                onClick={withdraw}
                disabled={loading}
                className="rounded-lg bg-gray-900 text-white px-4 py-2 disabled:opacity-60"
              >
                Withdraw
              </button>
            </div>
          </div>
        </div>

        {msg && <p className="mt-4 text-sm text-gray-700">{msg}</p>}
      </div>

      <div className="rounded-2xl bg-white p-6 shadow">
        <h2 className="text-xl font-semibold mb-3 text-black">Recent Transactions</h2>
        {txs.length === 0 ? (
          <p className="text-sm text-gray-600">No transactions yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-gray-600">
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Description</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.id} className="border-t text-gray-600">
                    <td className="py-2 pr-4 capitalize">{t.type}</td>
                    <td className="py-2 pr-4">{Number(t.amount).toLocaleString()}</td>
                    <td className="py-2 pr-4">{t.description ?? "-"}</td>
                    <td className="py-2">{new Date(t.created_at).toLocaleString()}</td>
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
