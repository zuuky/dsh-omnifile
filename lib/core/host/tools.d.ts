declare const TOOL_NAME = "dshomnifile";
/** 注册模型工具（ctx.tools）。getConfig 由组合根注入（读取当前生效配置）。 */
export declare function registerOmnifileTool(ctx: any, getConfig: () => Record<string, any>): void;
export { TOOL_NAME };
