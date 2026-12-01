import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import { mockDayRecordRepository, mockTransactionManager, mockTimezoneService } from "./mocks";
export function mockDayCacheService(transactionManager = mockTransactionManager()): DayCacheService {
    return new DayCacheService({ transactionManager, dayRecordRepository: mockDayRecordRepository(), timezoneService: mockTimezoneService() });
}
