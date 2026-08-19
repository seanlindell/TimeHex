import type { Tag } from "~~/shared/types/service/Tag";

export interface ITagService {
  getAllTags(userId: number): Promise<Tag[]>;

  getTagById(tagId: number, userId: number): Promise<Tag | null>;

  createTag(userId: number, name: string, code: string, color: string): Promise<boolean>;

  /** Every field is optional; an omitted one keeps the stored value. */
  updateTag(tagId: number, userId: number, name?: string, code?: string, color?: string): Promise<boolean>;

  deleteTag(tagId: number, userId: number): Promise<boolean>;
}
