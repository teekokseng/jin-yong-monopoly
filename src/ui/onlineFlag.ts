// True only when this bundle was built with VITE_ONLINE=1
export const onlineEnabled = import.meta.env.VITE_ONLINE === "1";
