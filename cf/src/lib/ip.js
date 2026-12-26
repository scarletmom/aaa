export const randomIPv4 = () => Array.from({ length: 4 }, () => Math.floor(Math.random() * 256)).join(".");
