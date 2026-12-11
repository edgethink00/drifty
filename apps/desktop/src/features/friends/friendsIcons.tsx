/* Stroke icons for the Friends page, drawn on the app 24px grid. */

export const iconProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
export function UserPlusIcon() { return <svg {...iconProps} width="16" height="16"><path d="M15 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="8.5" cy="8" r="3.5" /><path d="M19 8v6M22 11h-6" /></svg>; }
export function UserRemoveIcon() { return <svg {...iconProps} width="15" height="15"><path d="M15 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="8.5" cy="8" r="3.5" /><path d="m17 8 4 4m0-4-4 4" /></svg>; }
export function EyeIcon() { return <svg {...iconProps} width="14" height="14"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }
export function EyeOffIcon() { return <svg {...iconProps} width="15" height="15"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3 3.6M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18 12 18c1.6 0 3-.4 4.2-1" /><path d="M9.9 10a3 3 0 0 0 4.1 4.1" /></svg>; }
export function BellIcon() { return <svg {...iconProps} width="15" height="15"><path d="M6 9a6 6 0 0 1 12 0c0 3 .8 5.2 2 6.5H4c1.2-1.3 2-3.5 2-6.5Z" /><path d="M10.3 19.5a2 2 0 0 0 3.4 0" /></svg>; }
export function BellOffIcon() { return <svg {...iconProps} width="15" height="15"><path d="M3 3l18 18M17.7 12.7c.2 1.2.7 2.2 1.8 2.8H8M6.3 8.2A6 6 0 0 1 16.6 6.4" /><path d="M6 9v.5c0 2.6-.7 4.6-2 6h4M10.3 19.5a2 2 0 0 0 3.4 0" /></svg>; }
export function DotsIcon() { return <svg {...iconProps} width="16" height="16"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>; }
export function CopyIcon() { return <svg {...iconProps} width="14" height="14"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>; }
export function CloseIcon() { return <svg {...iconProps} width="16" height="16"><path d="M6 6l12 12M18 6 6 18" /></svg>; }
export function PlusIcon() { return <svg {...iconProps} width="14" height="14"><path d="M12 5v14M5 12h14" /></svg>; }
export function FlameIcon() { return <svg {...iconProps} width="14" height="14"><path d="M12 3c1 3 4.5 4.6 4.5 9a4.5 4.5 0 0 1-9 0c0-1.8.8-3.1 1.8-4.1.2 1.4 1 2.3 2.1 2.5C11 8 11 5.4 12 3Z" /></svg>; }
export function LinkIcon() { return <svg {...iconProps} width="16" height="16"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>; }
export function GiftIcon() { return <svg {...iconProps} width="16" height="16"><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>; }
export function RefreshIcon() { return <svg {...iconProps} width="14" height="14"><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3v5h5" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 21v-5h-5" /></svg>; }
export function AlertIcon() { return <svg {...iconProps} width="16" height="16"><path d="M12 4 2.8 19.5h18.4Z" /><path d="M12 10v4M12 17h.01" /></svg>; }
export function UsersIcon() { return <svg {...iconProps} width="14" height="14"><path d="M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1" /><circle cx="9.5" cy="8" r="3.5" /><path d="M21 20v-1a4 4 0 0 0-3-3.9M15.5 4.6a3.5 3.5 0 0 1 0 6.8" /></svg>; }
export function MailIcon() { return <svg {...iconProps} width="16" height="16"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>; }
export function CheckIcon() { return <svg {...iconProps} width="14" height="14"><path d="m5 12 5 5 9-10" /></svg>; }
export function HashIcon() { return <svg {...iconProps} width="16" height="16"><path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" /></svg>; }
