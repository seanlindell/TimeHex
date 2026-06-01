import { createContainer, asClass, InjectionMode, type AwilixContainer } from "awilix";
import type { IEntryRepository } from "../../app/utils/server/repositories/interfaces/IEntryRepository";
import type { ITagRepository } from "../../app/utils/server/repositories/interfaces/ITagRepository";
import type { IEntryService } from "../../app/utils/server/services/interfaces/IEntryService";
import type { ITagService } from "../../app/utils/server/services/interfaces/ITagService";
import { EntryRepository } from "../../app/utils/server/repositories/EntryRepository";
import { TagRepository } from "../../app/utils/server/repositories/TagRepository";
import { EntryService } from "../../app/utils/server/services/EntryService";
import { TagService } from "../../app/utils/server/services/TagService";

// Type map so container.resolve() is fully typed
export interface AppContainer {
  entryRepository: IEntryRepository;
  tagRepository: ITagRepository;
  entryService: IEntryService;
  tagService: ITagService;
}

let container: AwilixContainer<AppContainer> | null = null;

export function getContainer(): AwilixContainer<AppContainer> {
  if (container) return container;

  container = createContainer<AppContainer>({
    injectionMode: InjectionMode.PROXY, // default — names match
    strict: true, // throw on unresolved deps instead of returning undefined
  });

  container.register({
    entryRepository: asClass(EntryRepository).singleton(),
    tagRepository: asClass(TagRepository).singleton(),
    entryService: asClass(EntryService).singleton(),
    tagService: asClass(TagService).singleton(),
  });

  return container;
}