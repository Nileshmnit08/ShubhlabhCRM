// FA-HOME-CORPORATE-UI-03: home greeting, from the device's local time.

/** 05:00–11:59 morning, 12:00–16:59 afternoon, 17:00–04:59 evening. */
export const greetingFor = (date) => {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
};

export const firstNameOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'Staff';
