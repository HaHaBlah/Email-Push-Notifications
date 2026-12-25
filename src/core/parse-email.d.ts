import type { ParseEmailModule, ParsedEmail } from "../types.js";

export declare const parseEmail: ParseEmailModule["parseEmail"];
export declare function decodeMimeHeader(header: string): string;
export declare function stripHtml(html: string): string;
export declare function parseEmailSimple(rawEmail: string, maxBodyLength?: number): ParsedEmail;
