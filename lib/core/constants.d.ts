/** dsh-omnifile 双端共用常量——唯一来源。 */
/** 设置命名空间（宿主 settings 与客户端 /api 路径共用）。 */
export declare const NAMESPACE = "omnifile";
/** 输入引用源名称（@ 文件选择器 / 序列化的 source 名）。 */
export declare const SOURCE = "\u6587\u4EF6";
/** 输入引用前缀（serialize / 卡片识别共用：「文件：」）。 */
export declare const SOURCE_REF: string;
/** 文件类别（宿主 fileKind 与客户端卡片/kinds 共用）。 */
export declare const KIND_IMAGE = "image";
export declare const KIND_DOC = "doc";
export declare const KIND_TEXT = "text";
export declare const KIND_MEDIA = "media";
export declare const KIND_OTHER = "other";
