declare const VISION_HINT_RE: RegExp;
interface CatalogEntry {
    provider: string;
    settingsNs: string;
    settingsPath: string[];
    route: string;
}
/** 整理「设置-模型」目录：settingsNs → {provider, route}。 */
declare function catalogByNs(ctx: any): Map<string, CatalogEntry>;
/** 推断一个模型名是否包含视觉特征关键字（adapter 未声明能力时兜底）。 */
declare function looksVision(modelId: string, modelName: string): boolean;
/** 全面枚举当前生效的多模态候选模型（供 /api/omnifile/models 与设置页）。 */
export declare function enumerateModels(ctx: any): Promise<any[]>;
export { VISION_HINT_RE, catalogByNs, looksVision };
