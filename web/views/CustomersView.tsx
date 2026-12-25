import { useEffect, useMemo, useState } from 'react';
import { Ban, CheckCircle2, RefreshCw, Search, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';

type Customer = {
  id: string;
  phoneMasked: string;
  status: 'active' | 'banned';
  banReason: string | null;
  dailyLimit: number;
  dailyCount: number;
  totalSent: number;
  totalVerified: number;
  createdAt: string;
  lastLoginAt: string | null;
  phone: string;
};

type CustomerLog = { id: string; event: string; status: string; detail: string; createdAt: string };

export function CustomersView() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [limitDraft, setLimitDraft] = useState<Record<string, string>>({});
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [logs, setLogs] = useState<CustomerLog[]>([]);
  const [allLogs, setAllLogs] = useState<CustomerLog[]>([]);
  const load = async () => {
    setBusy(true);
    try { const [result, activity] = await Promise.all([apiRequest<{ customers: Customer[] }>('/api/admin/customers'), apiRequest<{ logs: CustomerLog[] }>('/api/admin/customer-logs')]); setCustomers(result.customers || []); setAllLogs(activity.logs || []); } finally { setBusy(false); }
  };
  useEffect(() => { load().catch(() => {}); }, []);
  const filtered = useMemo(() => customers.filter((customer) => `${customer.phoneMasked} ${customer.status}`.toLowerCase().includes(query.toLowerCase())), [customers, query]);
  const update = async (customer: Customer, patch: Record<string, unknown>) => {
    const result = await apiRequest<{ customer: Customer }>(`/api/admin/customers/${customer.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    setCustomers((prev) => prev.map((item) => item.id === customer.id ? result.customer : item));
  };
  const viewLogs = async (customer: Customer) => {
    const result = await apiRequest<{ logs: CustomerLog[] }>(`/api/admin/customers/${customer.id}/logs`);
    setSelectedCustomer(customer);
    setLogs(result.logs || []);
  };
  return <div className="flex flex-col gap-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="m-0 text-xs font-black uppercase tracking-[.18em] text-emerald-600">Provider control</p><h2 className="m-0 mt-1 text-xl font-black text-slate-900">Customer accounts</h2><p className="m-0 mt-1 text-sm text-slate-500">Manage users, limits, suspensions, and account health.</p></div><button onClick={() => load()} className="freewa-icon-button inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold"><RefreshCw className={busy ? 'size-4 animate-spin' : 'size-4'} /> Refresh</button></div>
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm"><Search className="size-4 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search phone or status" className="w-full border-0 bg-transparent text-sm outline-none" /></div>
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-400"><tr><th className="px-4 py-3">Customer number</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Usage</th><th className="px-4 py-3">Totals</th><th className="px-4 py-3">Limit / actions</th></tr></thead><tbody>{filtered.map((customer) => <tr key={customer.id} className="border-t border-slate-100"><td className="px-4 py-4"><div className="font-bold text-slate-900">+{customer.phone}</div><div className="mt-1 text-xs text-slate-400">Joined {new Date(customer.createdAt).toLocaleDateString()}</div></td><td className="px-4 py-4"><span className={customer.status === 'banned' ? 'rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700' : 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700'}>{customer.status}</span>{customer.banReason && <div className="mt-2 max-w-[180px] text-xs text-red-500">{customer.banReason}</div>}</td><td className="px-4 py-4 font-semibold text-slate-700">{customer.dailyCount} / {customer.dailyLimit} today</td><td className="px-4 py-4 text-xs text-slate-500">{customer.totalSent} sent · {customer.totalVerified} verified</td><td className="px-4 py-4"><div className="flex flex-wrap items-center gap-2"><input value={limitDraft[customer.id] ?? customer.dailyLimit} onChange={(e) => setLimitDraft((prev) => ({ ...prev, [customer.id]: e.target.value }))} className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" /><button onClick={() => update(customer, { dailyLimit: Number(limitDraft[customer.id] ?? customer.dailyLimit) })} className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white">Set</button><button onClick={() => viewLogs(customer)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600">Logs</button><button onClick={() => update(customer, customer.status === 'banned' ? { status: 'active', banReason: null } : { status: 'banned', banReason: 'Suspended by provider admin.' })} className={customer.status === 'banned' ? 'inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700' : 'inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700'}>{customer.status === 'banned' ? <CheckCircle2 className="size-3.5" /> : <Ban className="size-3.5" />}{customer.status === 'banned' ? 'Unban' : 'Ban'}</button></div></td></tr>)}</tbody></table>{filtered.length === 0 && <div className="grid place-items-center gap-2 px-6 py-16 text-center text-slate-400"><Users className="size-8" /><p className="m-0 text-sm">No customer accounts yet.</p></div>}</div></div>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h3 className="m-0 text-base font-black text-slate-900">All customer activity</h3><p className="mt-1 text-xs text-slate-400">Provider admin view: every customer event, sender action, API event, and support request.</p><div className="mt-4 grid gap-2">{allLogs.slice(0, 30).map((log) => <div key={log.id} className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 px-3 py-3"><div><div className="text-xs font-black text-slate-700">{customers.find((item) => item.id === (log as CustomerLog & { userId?: string }).userId)?.phone ? `+${customers.find((item) => item.id === (log as CustomerLog & { userId?: string }).userId)?.phone} · ` : ''}{log.event}</div><div className="mt-1 text-xs text-slate-500">{log.detail}</div></div><time className="shrink-0 text-[10px] text-slate-400">{new Date(log.createdAt).toLocaleString()}</time></div>)}{allLogs.length === 0 && <p className="m-0 text-sm text-slate-400">No customer activity yet.</p>}</div></section>
    {selectedCustomer && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><div><h3 className="m-0 text-base font-black text-slate-900">Logs for {selectedCustomer.phoneMasked}</h3><p className="m-0 mt-1 text-xs text-slate-400">Customer activity and support events</p></div><button onClick={() => setSelectedCustomer(null)} className="text-xs font-bold text-slate-500">Close</button></div><div className="mt-4 flex flex-col gap-2">{logs.length ? logs.map((log) => <div key={log.id} className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 px-3 py-3"><div><div className="text-xs font-black text-slate-700">{log.event}</div><div className="mt-1 text-xs text-slate-500">{log.detail}</div></div><time className="shrink-0 text-[10px] text-slate-400">{new Date(log.createdAt).toLocaleString()}</time></div>) : <p className="m-0 text-sm text-slate-400">No activity yet.</p>}</div></section>}
  </div>;
}
