import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Flame, X } from 'lucide-react';
import './Toast.css';

const Toast = ({ message, type = 'SUCCESS', onClose }) => {
  const shouldReduceMotion = useReducedMotion();
  const tone = String(type || 'SUCCESS').toUpperCase();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    const duration = tone === 'ERROR' ? 5200 : 3800;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [onClose, paused, tone]);

  const Icon = tone === 'ERROR' ? AlertCircle : tone === 'MERCY' ? Flame : CheckCircle2;

  return (
    <div className="toast-stage" aria-live={tone === 'ERROR' ? 'assertive' : 'polite'}>
      <motion.div
        className={`toast-root ${tone.toLowerCase()}`}
        role={tone === 'ERROR' ? 'alert' : 'status'}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
        transition={{ duration: shouldReduceMotion ? 0.12 : 0.2, ease: [0.16, 1, 0.3, 1] }}
      >
        <span className="toast-icon" aria-hidden="true">
          <Icon size={17} strokeWidth={2} />
        </span>
        <p className="toast-message">{message}</p>
        <button className="toast-close" type="button" onClick={onClose} aria-label="Dismiss notification">
          <X size={15} strokeWidth={1.9} />
        </button>
      </motion.div>
    </div>
  );
};

export default Toast;
