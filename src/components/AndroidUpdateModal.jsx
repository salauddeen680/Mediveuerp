import React, { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { Button, Modal } from './ui';
import { dismissAndroidUpdate, getAndroidUpdateState, openAndroidUpdate, subscribeAndroidUpdates } from '../lib/androidUpdates';

export default function AndroidUpdateModal() {
  const [state, setState] = useState(getAndroidUpdateState());
  const [error, setError] = useState('');
  useEffect(() => subscribeAndroidUpdates(setState), []);
  if (!state.open || !state.available) return null;
  return <Modal isOpen title="New Update Available" size="sm" onClose={dismissAndroidUpdate} dismissible={!state.forceUpdate}>
    <div className="text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-sky/10 text-brand-sky"><Smartphone size={24} /></span>
      <p className="mt-4 text-sm text-slate-300">A new version of MEDIVEU ERP is ready to install.</p>
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white/[0.04] p-4 text-left text-sm">
        <div><p className="text-xs text-slate-400">Current version</p><p className="mt-1 font-semibold text-white">v{state.currentVersion}</p></div>
        <div><p className="text-xs text-slate-400">New version</p><p className="mt-1 font-semibold text-white">v{state.latestVersionName}</p></div>
      </div>
      {state.releaseNotes && <div className="mt-4 text-left"><h3 className="text-sm font-semibold text-white">What&apos;s New</h3><p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap text-sm text-slate-300">{state.releaseNotes}</p></div>}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      <Button className="mt-5 w-full" onClick={() => void openAndroidUpdate().catch(() => setError('Could not open the download. Please try again.'))}>Update Now</Button>
      {!state.forceUpdate && <button type="button" className="mt-3 text-sm text-slate-400 hover:text-white" onClick={dismissAndroidUpdate}>Later</button>}
    </div>
  </Modal>;
}
