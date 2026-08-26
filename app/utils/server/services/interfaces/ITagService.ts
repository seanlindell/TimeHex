import type { Tag } from "~~/shared/types/service/Tag";
import type { WriteResult } from "./WriteResult";

export interface ITagService {
  getAllTags(userId: number): Promise<Tag[]>;

  getTagById(tagId: number, userId: number): Promise<Tag | null>;

  /** Name, code and color are whatever the client posted; the service validates them. */
  createTag(userId: number, name: unknown, code: unknown, color: unknown): Promise<WriteResult>;

  /** Every field is optional; an omitted one keeps the stored value. */
  updateTag(tagId: number, userId: number, name?: unknown, code?: unknown, color?: unknown): Promise<WriteResult>;

  deleteTag(tagId: number, userId: number): Promise<boolean>;
}
