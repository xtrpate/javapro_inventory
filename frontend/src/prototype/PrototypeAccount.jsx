import { useEffect, useId, useRef, useState } from 'react';
import IconBell from '@tabler/icons-react/icons/IconBell';
import { AccountProfile } from './AccountProfile.jsx';
import { NotificationPanel } from './NotificationPanel.jsx';
import { useDemo } from './components.jsx';

export function PrototypeAccount({ user }) {
  const { data, notify } = useDemo();
  const [open, setOpen] = useState(null);
  const controls = useRef(null);
  const bell = useRef(null);
  const profile = useRef(null);
  const id = useId();
  const unread = data.stockAlerts.filter(alert => !alert.readAt).length;

  useEffect(() => {
    if (!open) return;
    const container = controls.current;
    const trigger = open === 'profile' ? profile.current : bell.current;
    container.querySelector('[data-popover-start]')?.focus({ preventScroll: true });
    function outside(event) { if (!container.contains(event.target)) setOpen(null); }
    function escape(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setOpen(null);
      trigger?.focus();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const close = () => setOpen(null);
  const toggle = name => () => setOpen(current => current === name ? null : name);
  return <div className="prototype-account" ref={controls}>
    <button type="button" className="notification-trigger" ref={bell} aria-label={'Notifications' + (unread ? ', ' + unread + ' unread' : '')}
      aria-expanded={open === 'notifications'} aria-controls={open === 'notifications' ? id : undefined} onClick={toggle('notifications')}>
      <IconBell size={22} stroke={1.8} aria-hidden="true" />
      {unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
    <span className="account-separator" aria-hidden="true" />
    <AccountProfile user={user} open={open === 'profile'} onToggle={toggle('profile')} onSettings={close} triggerRef={profile}
      onLogOut={() => {
        close();
        profile.current?.focus();
        notify('Log Out is a prototype action. Authentication is not connected.');
      }} />
    {open === 'notifications' && <NotificationPanel id={id} onClose={close} />}
  </div>;
}
