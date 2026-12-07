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

  return (
    <div
      ref={wrapRef}
      className={`mx-auto flex w-full min-w-0 justify-center ${safeZoom > 1 || isEditing ? 'overflow-x-auto overflow-y-visible' : 'overflow-hidden'}`}
      style={{
        height: height ? `${height}px` : undefined,
        width: safeZoom > 1 ? `${width * scale}px` : '100%',
      }}
    >
      <div
        className="mx-auto shrink-0"
        style={{
          width: `${width}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top center',
        }}
      >
        <div id={id} ref={paperRef} className="w-full shadow-2xl">
          <Component doc={doc} />
        </div>
      </div>
    </div>
  );
});

export default InvoicePreview;
