import React, { useEffect, useState } from 'react';
import { addDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { storeCollection } from '../lib/storeAccess';
import { readableFirebaseError } from '../lib/firebaseError';

export function useSections(storeId) {
  const [sections, setSections] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    setSections([]);
    setError('');
    if (!storeId) return undefined;
    return onSnapshot(storeCollection(storeId, 'sections'), (snapshot) => {
      setSections(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).filter((item) => item.name).sort((a, b) => a.name.localeCompare(b.name)));
      setError('');
    }, (failure) => setError(readableFirebaseError(failure, 'Sections could not be loaded.')));
  }, [storeId]);
  return { sections, error };
}

export default function Sections({ storeId, sections, error, value, onChange, canManage, showToast }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const add = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    if (sections.some((section) => section.name.toLowerCase() === trimmed.toLowerCase())) {
      showToast?.('That section already exists.', 'error');
      return;
    }
    setSaving(true);
    try {
      await addDoc(storeCollection(storeId, 'sections'), { name: trimmed, createdAt: serverTimestamp() });
      setName('');
      showToast?.('Section added');
    } catch (failure) {
      showToast?.(readableFirebaseError(failure, 'Section could not be added.'), 'error');
    } finally { setSaving(false); }
  };
  return <div className="flex flex-wrap items-end gap-3">
    <label className="flex flex-col gap-1 text-sm text-slate-300">Category / section
      <select value={value} onChange={(event) => onChange(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white"><option value="">All sections</option>{sections.map((section) => <option key={section.id} value={section.name}>{section.name}</option>)}</select>
    </label>
    {canManage && <form onSubmit={add} className="flex flex-wrap items-end gap-2"><label className="flex flex-col gap-1 text-sm text-slate-300">New section<input value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white" placeholder="Section name" /></label><button type="submit" disabled={saving || !name.trim()} className="btn-secondary disabled:opacity-50">{saving ? 'Adding…' : 'Add section'}</button></form>}
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
  </div>;
}
