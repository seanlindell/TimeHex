import type { Tag } from "~~/shared/types/service/Tag";

export interface ITagService {
  getAllTags(userId: number): Promise<Tag[]>;
}