import React, { useEffect, useMemo, useRef, useState } from 'react';
import { messageParts } from '../../lib/chatLinks';
import { parseChatMessageBlocks } from '../../lib/chatFormat';
import { loadChatImage, loadChatLink } from '../../services/chatLinkService';
import './ChatMessageText.css';

const renderInlineToken = (token, key) => {
  switch (token.type) {
    case 'link':
      return <a key={key} className="chat-text-link" href={token.href} target="_blank" rel="noopener noreferrer">{token.text}</a>;
    case 'bold':
      return <strong key={key} className="chat-fmt-bold">{token.text}</strong>;
    case 'italic':
      return <em key={key} className="chat-fmt-italic">{token.text}</em>;
    case 'strike':
      return <del key={key} className="chat-fmt-strike">{token.text}</del>;
    case 'code':
      return <code key={key} className="chat-fmt-code">{token.text}</code>;
    default:
      return <React.Fragment key={key}>{token.text}</React.Fragment>;
  }
};

const renderLines = (lines, blockIndex) => lines.map((tokens, lineIdx) => (
  <React.Fragment key={`${blockIndex}-${lineIdx}`}>
    {lineIdx > 0 && '\n'}
    {tokens.map((token, tokenIdx) => renderInlineToken(token, `${blockIndex}-${lineIdx}-${tokenIdx}`))}
  </React.Fragment>
));

export const ChatMessageText = ({ text, kind, messageId, onLayout, meta = null }) => {
  const parts = useMemo(() => messageParts(text), [text]);
  const blocks = useMemo(() => parseChatMessageBlocks(text), [text]);
  const hasLink = parts.some((part) => part.href);
  const anchor = useRef(null), layout = useRef(onLayout);
  const [preview, setPreview] = useState(null), [image, setImage] = useState('');
  layout.current = onLayout;

  useEffect(() => {
    if (!hasLink || !messageId) return;
    let alive = true, started = false, objectURL;
    const controller = new AbortController();
    setPreview(null); setImage('');
    const start = async () => {
      if (started) return; started = true;
      const context = { kind, messageId };
      try {
        const result = await loadChatLink(context);
        if (!alive || result.status !== 'READY') return;
        setPreview(result);
        if (result.imageVersion) {
          const blob = await loadChatImage(context, result.imageVersion, controller.signal);
          if (alive) { objectURL = URL.createObjectURL(blob); setImage(objectURL); }
        }
      } catch { /* The message and its original link remain usable. */ }
    };
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); void start(); }
    }, { rootMargin: '200px' });
    if (observer && anchor.current) observer.observe(anchor.current); else void start();
    return () => { alive = false; controller.abort(); observer?.disconnect(); if (objectURL) URL.revokeObjectURL(objectURL); };
  }, [hasLink, kind, messageId]);

  useEffect(() => { if (preview) layout.current?.(); }, [preview, image]);

  const lastBlock = blocks[blocks.length - 1];
  const canFloatMetaInline = Boolean(meta) && !preview && lastBlock?.type === 'paragraph';

  return (
    <div className="chat-text-flow" ref={anchor}>
      {blocks.map((block, blockIdx) => {
        const isLast = blockIdx === blocks.length - 1;
        if (block.type === 'quote') {
          return (
            <blockquote key={blockIdx} className="chat-fmt-quote">
              {renderLines(block.lines, blockIdx)}
            </blockquote>
          );
        }
        return (
          <p key={blockIdx} className={`chat-text-para ${isLast && canFloatMetaInline ? 'has-inline-meta' : ''}`}>
            {renderLines(block.lines, blockIdx)}
            {isLast && canFloatMetaInline && meta}
          </p>
        );
      })}
      {preview && (
        <a className="chat-link-preview" href={preview.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${preview.title} on ${preview.domain}`}>
          <span className="chat-link-copy">
            <span className="chat-link-domain">{preview.domain.replace(/^www\./, '')}</span>
            <strong>{preview.title}</strong>
            {preview.description && <span className="chat-link-description">{preview.description}</span>}
          </span>
          {preview.imageVersion && (
            <span className={`chat-link-picture ${image ? 'is-loaded' : ''}`} aria-hidden="true">
              {image && <img src={image} alt="" width="76" height="92" onError={() => setImage('')} />}
            </span>
          )}
        </a>
      )}
      {meta && !canFloatMetaInline && <div className="chat-text-meta-row">{meta}</div>}
    </div>
  );
};
