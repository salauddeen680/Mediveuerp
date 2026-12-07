import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { getTemplate } from './index';

const InvoicePreview = forwardRef(function InvoicePreview({ doc, templateId, zoom = 1, id = 'invoice-print' }, paperRef) {
  const wrapRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(0);
  const template = getTemplate(templateId);
  const { Component, width = 794 } = template || {};
  const safeZoom = Number.isFinite(Number(zoom)) && Number(zoom) > 0 ? Number(zoom) : 1;
  const isEditing = Boolean(doc?.onEdit);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const update = () => {
      const available = Math.max(0, wrap.clientWidth || 0);
      const baseWidth = Math.max(1, Number(width) || 794);
      const s = available > 0 ? Math.min(1, available / baseWidth) * safeZoom : safeZoom;
      setScale(s);
      const paper = wrap.querySelector(`[id="${id}"]`);
      if (paper) setHeight(paper.offsetHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    const paper = wrap.querySelector(`[id="${id}"]`);
    if (paper) ro.observe(paper);
    return () => ro.disconnect();
  }, [width, templateId, safeZoom, id]);

  if (!Component) return null;

  const scaledWidth = Math.round(width * scale);
  // The sizer occupies exactly the scaled paper footprint and is centered with auto
  // margins; the paper scales from its top-left corner inside it. This avoids the
  // flex-overflow offset that produced a blank strip on the left in mobile WebViews.
  return (
    <div ref={wrapRef} className="w-full min-w-0" style={{ width: zoom > 1 ? scaledWidth : undefined }}>
      <div className={zoom > 1 || doc.onEdit ? 'overflow-visible' : 'overflow-hidden'} style={{ width: scaledWidth, height: height || undefined, marginInline: 'auto' }}>
        <div className="invoice-preview-scaler" style={{ width, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
          <div id={id} ref={paperRef} className="shadow-2xl">
            <Component doc={doc} />
          </div>
        </div>
      </div>
    </div>
  );
});

export default InvoicePreview;
