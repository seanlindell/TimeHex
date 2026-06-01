import { db } from "~~/shared/db";
import type { IDatabaseFactory } from "./interfaces/IDatabaseFactory";


export class DatabaseFactory implements IDatabaseFactory {
  getDatabaseDriver(): typeof db {
    return db;
  }
}