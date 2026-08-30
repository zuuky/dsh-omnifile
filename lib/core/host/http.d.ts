declare function readBody(req: any, maxBytes: number): Promise<Buffer>;
declare function writeJson(res: any, status: number, body: unknown): void;
declare function readJsonBody(req: any, maxBytes?: number): Promise<Record<string, any>>;
export { readBody, writeJson, readJsonBody };
