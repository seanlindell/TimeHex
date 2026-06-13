import { describe, it, expect, beforeEach, vi } from "vitest";
import { TimezoneService } from "~~/app/utils/server/services/TimezoneService";
import { mockTimezoneRepository } from "../helpers/mocks";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";

describe("TimezoneService", () => {
	let timezoneRepository: ITimezoneRepository;
	let service: TimezoneService;

	beforeEach(() => {
		timezoneRepository = mockTimezoneRepository();
		service = new TimezoneService({ timezoneRepository });
	});

	describe("getAllTimezones", () => {
		it("maps repository rows to service models", async () => {
			vi.mocked(timezoneRepository.getAllTimezones).mockResolvedValue([
				{ id: 1, name: "America/New_York" },
				{ id: 2, name: "Europe/London" },
			]);

			const result = await service.getAllTimezones();

			expect(result).toEqual([
				{ Id: 1, Name: "America/New_York" },
				{ Id: 2, Name: "Europe/London" },
			]);
			expect(timezoneRepository.getAllTimezones).toHaveBeenCalledTimes(1);
		});
	});

	describe("getTimezonesForDay", () => {
		it("queries the repository for the start- and end-of-day timezone names", async () => {
			vi.mocked(timezoneRepository.getMostRecentTimezoneNameBefore)
				.mockResolvedValueOnce("America/Chicago")
				.mockResolvedValueOnce("America/Denver");

			const result = await service.getTimezonesForDay(7, "2026-06-13");

			// 2026-06-13T00:00:00Z and 2026-06-13T23:59:59Z as unix seconds.
			const dayStartUTC = Math.floor(Date.parse("2026-06-13T00:00:00Z") / 1000);
			const dayEndUTC = Math.floor(Date.parse("2026-06-13T23:59:59Z") / 1000);

			expect(result).toEqual({ StartTimeZoneName: "America/Chicago", EndTimeZoneName: "America/Denver" });
			expect(timezoneRepository.getMostRecentTimezoneNameBefore).toHaveBeenCalledTimes(2);
			expect(timezoneRepository.getMostRecentTimezoneNameBefore).toHaveBeenNthCalledWith(1, 7, dayStartUTC);
			expect(timezoneRepository.getMostRecentTimezoneNameBefore).toHaveBeenNthCalledWith(2, 7, dayEndUTC);
		});

		it("defaults to America/New_York when the user has no timezone history", async () => {
			vi.mocked(timezoneRepository.getMostRecentTimezoneNameBefore).mockResolvedValue(null);

			const result = await service.getTimezonesForDay(7, "2026-06-13");

			expect(result).toEqual({ StartTimeZoneName: "America/New_York", EndTimeZoneName: "America/New_York" });
		});
	});
});
