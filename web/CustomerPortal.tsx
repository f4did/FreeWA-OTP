import { useEffect, useState } from 'react';
import { BookOpen, Copy, LifeBuoy, LogIn, RefreshCw, ShieldAlert, Trash2, UserRound } from 'lucide-react';
import { apiRequest } from './lib/api';
import logo from '../assets/freewa-logo-transparent.png';

type Customer = {
  id: string;
  phoneMasked: string;
  status: 'active' | 'banned';
  banReason: string | null;
  dailyLimit: number;
  dailyCount: number;
  totalSent: number;
  totalVerified: number;
  apiKeyPrefix: string;
};
type CustomerSender = { id: string; label: string; phone: string | null; status: string; pairingCode: string | null; ready: boolean; dayCount: number; dailyCap: number };

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || window.location.origin).replace(/\/+$/, '');

export function CustomerPortal() {
  const [user, setUser] = useState<Customer | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [supportUrl, setSupportUrl] = useState('mailto:support@freewaotp.com');
  const [copied, setCopied] = useState(false);
  const [senders, setSenders] = useState<CustomerSender[]>([]);
  const [senderLabel, setSenderLabel] = useState('My WhatsApp number');
  const [senderPhone, setSenderPhone] = useState('');
  const [senderBusy, setSenderBusy] = useState(false);

  const loadUser = async () => {
    try {
      const result = await apiRequest<{ ok: boolean; user: Customer; supportUrl: string }>('/api/auth/customer/me');
      setUser(result.user);
      setSupportUrl(result.supportUrl || supportUrl);
    } catch {
      setUser(null);
    }
  };

  useEffect(() => {
    loadUser();
    apiRequest<{ supportUrl?: string }>('/api/portal/config').then((data) => {
      if (data.supportUrl) setSupportUrl(data.supportUrl);
    }).catch(() => {});
  }, []);

  const requestOtp = async () => {
    setBusy(true); setError('');
    try {
      await apiRequest('/api/auth/customer/request-otp', { method: 'POST', body: JSON.stringify({ phone }) });
      setStep('otp');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to send OTP.'); }
    finally { setBusy(false); }
  };

  const verifyOtp = async () => {
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ user: Customer; apiKey?: string }>('/api/auth/customer/verify-otp', {
        method: 'POST', body: JSON.stringify({ phone, otp }),
      });
      setUser(result.user);
      if (result.apiKey) setApiKey(result.apiKey);
    } catch (err) { setError(err instanceof Error ? err.message : 'Invalid OTP.'); }
    finally { setBusy(false); }
  };

  const logout = async () => {
    await apiRequest('/api/auth/customer/logout', { method: 'POST' }).catch(() => {});
    setUser(null); setStep('phone'); setOtp(''); setApiKey('');
  };

  const loadSenders = async () => {
    const result = await apiRequest<{ pool: { senders: CustomerSender[] } }>('/api/customer/senders');
    setSenders(result.pool?.senders || []);
  };

  useEffect(() => {
    if (user) loadSenders().catch(() => {});
  }, [user?.id]);

  const addSender = async () => {
    setSenderBusy(true); setError('');
    try {
      await apiRequest('/api/customer/senders', { method: 'POST', body: JSON.stringify({ label: senderLabel, phone: senderPhone }) });
      setSenderPhone('');
      await loadSenders();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to link sender.'); }
    finally { setSenderBusy(false); }
  };

  const copy = async (value: string) => {
    await navigator.clipboard?.writeText(value);
    setCopied(true); window.setTimeout(() => setCopied(false), 1500);
  };

  if (!user) {
    return (
      <div className="freewa-auth-screen flex min-h-dvh items-center justify-center p-4">
        <div className="freewa-auth-card w-full max-w-md rounded-3xl border p-7 shadow-xl">
          <div className="mb-8 flex items-center justify-between">
            <div className="flex items-center gap-3"><div className="freewa-logo size-12 overflow-hidden rounded-2xl"><img src={logo} className="size-full object-cover" alt="FreeWA-OTP" /></div><div><div className="text-lg font-black text-slate-900">FreeWA-OTP</div><div className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-600">Provider portal</div></div></div>
            <a href="/admin" className="text-xs font-bold text-slate-500 hover:text-emerald-700">Admin</a>
          </div>
          <div className="mb-6"><p className="mb-2 text-xs font-black uppercase tracking-[.2em] text-emerald-600">Customer access</p><h1 className="m-0 text-3xl font-black tracking-tight text-slate-900">Connect your app to WhatsApp OTP.</h1><p className="mt-3 text-sm leading-6 text-slate-500">Sign in with your phone number to get your private API credentials, usage limits, and integration docs.</p></div>
          <div className="flex flex-col gap-3">
            {step === 'phone' ? <><label className="text-xs font-bold text-slate-600">Mobile number</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500" /><button onClick={requestOtp} disabled={busy || !phone} className="freewa-primary rounded-xl px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Sending code…' : 'Send login OTP'}</button></> : <><label className="text-xs font-bold text-slate-600">Enter the OTP sent to {phone}</label><input autoFocus value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" placeholder="••••••" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-center text-lg font-black tracking-[.4em] outline-none focus:border-emerald-500" /><button onClick={verifyOtp} disabled={busy || otp.length < 4} className="freewa-primary rounded-xl px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Checking…' : 'Enter provider portal'}</button><button onClick={() => setStep('phone')} className="text-xs font-bold text-slate-500">Use another number</button></>}
            {error && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>}
          </div>
          <div className="mt-7 flex items-center gap-2 border-t border-slate-100 pt-5 text-xs text-slate-400"><ShieldAlert className="size-4" /> Your API key is shown only when it is created or rotated.</div>
        </div>
      </div>
    );
  }

  const endpoint = `${API_BASE}/api/v1/customer/send-otp`;
  const keyToShow = apiKey || user.apiKeyPrefix;
  return (
    <div className="freewa-auth-screen min-h-dvh p-4 md:p-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><div className="freewa-logo size-11 overflow-hidden rounded-2xl"><img src={logo} className="size-full object-cover" alt="FreeWA-OTP" /></div><div><div className="text-lg font-black text-slate-900">FreeWA-OTP</div><div className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-600">Customer workspace</div></div></div><div className="flex items-center gap-2"><a href={supportUrl} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600"><LifeBuoy className="size-4" /> Support</a><button onClick={logout} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">Sign out</button></div></header>
        {user.status === 'banned' ? <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-5"><div className="flex items-center gap-3 text-red-700"><ShieldAlert className="size-6" /><div><h2 className="m-0 text-lg font-black">Account suspended</h2><p className="m-0 mt-1 text-sm">{user.banReason || 'Your account is currently unavailable.'}</p></div></div><div className="mt-4 flex gap-2"><button onClick={() => apiRequest('/api/customer/support/appeal', { method: 'POST', body: JSON.stringify({ message: 'Please review my account.' }) })} className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">Request review</button><a href={supportUrl} className="rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700">Contact support</a></div></div> : null}
        <div className="mb-6"><p className="mb-2 text-xs font-black uppercase tracking-[.2em] text-emerald-600">Welcome back</p><h1 className="m-0 text-3xl font-black tracking-tight text-slate-900">Your OTP infrastructure, in one place.</h1><p className="mt-2 text-sm text-slate-500"><UserRound className="mr-1 inline size-4" /> {user.phoneMasked}</p></div>
        {apiKey && <div className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 shadow-sm"><p className="m-0 flex items-center gap-2 text-sm font-black uppercase tracking-[.14em] text-amber-800">⚠ Save or paste this key now</p><p className="mt-2 m-0 text-sm font-semibold text-amber-900">This is the only time the complete key will be displayed. Store it in your server environment or password manager.</p><div className="mt-3 flex items-center gap-2"><code className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-white px-3 py-3 text-xs font-bold text-slate-700">{apiKey}</code><button onClick={() => copy(apiKey)} className="rounded-xl bg-amber-600 p-3 text-white"><Copy className="size-4" /></button></div><p className="mt-2 m-0 text-xs font-bold text-amber-800">Never paste this key into public frontend code, screenshots, chat, or a Git repository.</p></div>}
        <div className="grid gap-5 md:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="m-0 text-xs font-bold uppercase tracking-wider text-slate-400">Daily usage</p><p className="mt-3 m-0 text-3xl font-black text-slate-900">{user.dailyCount}<span className="text-base font-bold text-slate-400"> / {user.dailyLimit}</span></p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="m-0 text-xs font-bold uppercase tracking-wider text-slate-400">Total sent</p><p className="mt-3 m-0 text-3xl font-black text-slate-900">{user.totalSent}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="m-0 text-xs font-bold uppercase tracking-wider text-slate-400">Verified</p><p className="mt-3 m-0 text-3xl font-black text-emerald-600">{user.totalVerified}</p></div></div>
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-black text-slate-900">Your WhatsApp sender numbers</h2><p className="mt-1 text-sm text-slate-500">Only numbers linked by you can send through your private API. Admin numbers are never shared with customers.</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">{senders.length} linked</span></div><div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]"><input value={senderLabel} onChange={(e) => setSenderLabel(e.target.value)} placeholder="Sender label" className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500" /><input value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} placeholder="WhatsApp number, e.g. 919876543210" className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500" /><button onClick={addSender} disabled={senderBusy || !senderPhone} className="freewa-primary rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{senderBusy ? 'Linking…' : 'Add & pair'}</button></div><div className="mt-4 grid gap-3">{senders.map((sender) => <div key={sender.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"><div><div className="font-black text-slate-900">{sender.label}</div><div className="mt-1 text-xs text-slate-500">{sender.phone || 'Number pending'} · {sender.status}{sender.ready ? ' · ready' : ''}</div>{sender.pairingCode && <div className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm font-black tracking-widest text-amber-900">Pairing code: {sender.pairingCode}</div>}</div><button onClick={async () => { if (!window.confirm('Remove this sender and its saved session?')) return; await apiRequest(`/api/customer/senders/${sender.id}`, { method: 'DELETE' }); await loadSenders(); }} className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700"><Trash2 className="size-3.5" /> Remove</button></div>)}{senders.length === 0 && <p className="m-0 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Add your WhatsApp number to activate your separate sending pool.</p>}</div></section>
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_.8fr]"><section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center gap-2"><BookOpen className="size-5 text-emerald-600" /><h2 className="m-0 text-lg font-black text-slate-900">Connect your site, bot, or app</h2></div><p className="mt-2 text-sm text-slate-500">Keep the key on your server, call Send OTP when a user requests login, then call Verify OTP after they submit the code.</p><div className="mt-4 grid gap-3 text-sm"><div className="rounded-xl bg-slate-50 p-3"><b>1. Send</b><span className="ml-2 text-slate-500">POST /api/v1/customer/send-otp</span></div><div className="rounded-xl bg-slate-50 p-3"><b>2. Show</b><span className="ml-2 text-slate-500">Ask your user to enter the WhatsApp OTP.</span></div><div className="rounded-xl bg-slate-50 p-3"><b>3. Verify</b><span className="ml-2 text-slate-500">POST /api/v1/customer/verify-otp with phone + otp.</span></div></div><pre className="mt-4 overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-6 text-emerald-300">{`const response = await fetch('${endpoint}', {\n  method: 'POST',\n  headers: {\n    'Content-Type': 'application/json',\n    'x-api-key': process.env.FREEWA_API_KEY\n  },\n  body: JSON.stringify({ phone: '9876543210' })\n});`}</pre><button onClick={() => copy(endpoint)} className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600"><Copy className="size-4" /> {copied ? 'Copied' : 'Copy endpoint'}</button></section><section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><div className="flex items-center gap-2"><LogIn className="size-5 text-blue-600" /><h2 className="m-0 text-lg font-black text-slate-900">API access</h2></div><p className="mt-3 text-sm text-slate-500">Current key</p><code className="mt-1 block overflow-x-auto rounded-lg bg-slate-100 px-3 py-3 text-xs font-bold text-slate-700">{keyToShow}</code><div className="mt-4 flex flex-wrap gap-2"><button onClick={async () => { const result = await apiRequest<{ apiKey: string; user: Customer }>('/api/customer/api-key/rotate', { method: 'POST' }); setApiKey(result.apiKey); setUser(result.user); }} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600"><RefreshCw className="size-4" /> {user.apiKeyPrefix.startsWith('Revoked') ? 'Issue new key' : 'Rotate key'}</button>{!user.apiKeyPrefix.startsWith('Revoked') && <button onClick={async () => { if (!window.confirm('Revoke this API key now? Any site or bot using it will stop working immediately.')) return; const result = await apiRequest<{ user: Customer }>('/api/customer/api-key/revoke', { method: 'POST' }); setApiKey(''); setUser(result.user); }} className="rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-700">Revoke key</button>}</div><p className="mt-4 text-xs leading-5 text-slate-400">Use the API only from a backend, bot process, serverless function, or automation worker. Do not expose the key in browser JavaScript.</p></section></div>
      </div>
    </div>
  );
}
