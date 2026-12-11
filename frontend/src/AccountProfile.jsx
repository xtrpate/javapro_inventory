import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import IconChevronDown from '@tabler/icons-react/icons/IconChevronDown';
import IconLogout from '@tabler/icons-react/icons/IconLogout';
import IconSettings from '@tabler/icons-react/icons/IconSettings';

function Avatar({ user }) {
  const [failedImage, setFailedImage] = useState(null);
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  return <span className="profile-avatar" aria-hidden="true">{user.profileImage && user.profileImage !== failedImage
    ? <img src={user.profileImage} alt="" onError={() => setFailedImage(user.profileImage)} /> : initials}</span>;
}

export function AccountProfile({ user, open, onToggle, onSettings, onLogOut, triggerRef }) {
  const panelId = useId();
  const role = user.role === 'admin' ? 'Administrator' : 'Inventory staff';
  return <>
    <button type="button" className="profile-trigger" ref={triggerRef} aria-expanded={open}
      aria-controls={open ? panelId : undefined} onClick={onToggle}>
      <span className="sr-only">Account menu for</span>
      <span className="profile-identity"><strong>{user.name}</strong><small>{role}</small></span>
      <Avatar user={user} />
      <IconChevronDown size={15} aria-hidden="true" />
    </button>
    {open && <section className="header-popover profile-popover" id={panelId} aria-label="Account menu">
      <div className="profile-summary"><Avatar user={user} /><div><strong>{user.name}</strong><small>{role}</small></div></div>
      <div className="profile-actions">
        <Link to="/settings" onClick={onSettings} data-popover-start><IconSettings size={18} aria-hidden="true" />Settings</Link>
        <button type="button" onClick={onLogOut}><IconLogout size={18} aria-hidden="true" />Log Out</button>
      </div>
    </section>}
  </>;
}
