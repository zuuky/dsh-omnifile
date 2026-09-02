declare function writeJson(res: any, status: number, body: unknown): void;
declare function readJsonBody(req: any, maxBytes?: number): Promise<Record<string, any>>;
export { writeJson, readJsonBody };
