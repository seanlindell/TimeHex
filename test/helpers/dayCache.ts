import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import { mockDayRecordRepository, mockTransactionManager, mockTimezoneService } from "./mocks";
export function mockDayCacheService(): DayCacheService {
    return new DayCacheService({ transactionManager: mockTransactionManager(), dayRecordRepository: mockDayRecordRepository(), timezoneService: mockTimezoneService() });
}
