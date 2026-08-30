/** 用系统默认程序在本地打开路径。 */
export declare function openLocally(path: string): Promise<{
    ok: boolean;
    error?: string;
}>;
/** 注册全部 /api/omnifile/* 路由。getConfig 由组合根注入（每次请求读取当前生效配置）。 */
export declare function registerRoutes(ctx: any, getConfig: () => Record<string, any>): void;
