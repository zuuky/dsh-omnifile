/** client 遥测落盘路径（绝对可见；插件 logger 不进 DSH 日志文件，故直接写临时 JSONL）。
 *  用全局 process.env（vite lib 构建不会为 node:os 生成 import，避免 os undefined）。 */
export declare const TELEMETRY_LOG: string;
/** 追加一行遥测 JSONL（client 或 host 侧共用；排障必见）。 */
export declare function appendTelemetry(level: string, message: string, data?: Record<string, any>): Promise<void>;
/** 用系统默认程序在本地打开路径。 */
export declare function openLocally(path: string): Promise<{
    ok: boolean;
    error?: string;
}>;
/** 注册全部 /api/omnifile/* 路由。getConfig 由组合根注入（每次请求读取当前生效配置）。 */
export declare function registerRoutes(ctx: any, getConfig: () => Record<string, any>): void;
