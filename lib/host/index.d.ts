import { Config } from '../core/host/config.js';
import { LOG_PREFIX } from '../core/host/logger.js';
export declare const name = "dsh-omnifile";
export declare const inject: string[];
export { Config };
export declare function apply(ctx: any, config?: Record<string, any>): () => void;
export { LOG_PREFIX };
export { pdfHasRasterImages, renderPdfPages } from '../core/host/pdfrender.js';
export { prepareImageBytes } from '../core/host/vision.js';
