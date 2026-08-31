const NAMESPACE = "omnifile";
const SOURCE = "文件";
const SOURCE_REF = SOURCE + "：";
const KIND_IMAGE = "image";
const KIND_DOC = "doc";
const KIND_TEXT = "text";
const KIND_MEDIA = "media";
const KIND_OTHER = "other";
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
export {
  KIND_DOC,
  KIND_IMAGE,
  KIND_MEDIA,
  KIND_OTHER,
  KIND_TEXT,
  NAMESPACE,
  SOURCE,
  SOURCE_REF,
  messageOf
};
