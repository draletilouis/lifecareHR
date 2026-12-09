import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export const nameOf = (p?: {firstName:string;lastName:string}|null) => p ? `${p.firstName} ${p.lastName}` : "Staff member";
