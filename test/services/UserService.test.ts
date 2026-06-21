import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { UserService } from "~~/app/utils/server/services/UserService";
import { mockUserRepository, mockTimezoneRepository, mockSettingsRepository, mockDashboardWidgetRepository, mockTransactionManager } from "../helpers/mocks";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IDashboardWidgetRepository } from "~~/app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";

describe("UserService", () => {
	let userRepository: IUserRepository;
	let timezoneRepository: ITimezoneRepository;
	let settingsRepository: ISettingsRepository;
	let dashboardWidgetRepository: IDashboardWidgetRepository;
	let transactionManager: ITransactionManager;
	let service: UserService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T12:00:00.000Z"));
		userRepository = mockUserRepository();
		timezoneRepository = mockTimezoneRepository();
		settingsRepository = mockSettingsRepository();
		dashboardWidgetRepository = mockDashboardWidgetRepository();
		transactionManager = mockTransactionManager();
		service = new UserService({ userRepository, timezoneRepository, settingsRepository, dashboardWidgetRepository, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const repoUser = (overrides: Partial<RepositoryUser> = {}): RepositoryUser => ({
		id: 7,
		username: "sean",
		email: "sean@example.com",
		email_verified: true,
		password: "hashed",
		google_id: null,
		...overrides,
	});

	const expectedServiceUser = {
		Id: 7,
		Username: "sean",
		Email: "sean@example.com",
		EmailVerified: true,
		Password: "hashed",
		GoogleId: null,
	};

	describe("getUserByEmail", () => {
		it("returns null when the user does not exist", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(null);

			expect(await service.getUserByEmail("x@example.com")).toBeNull();
		});

		it("maps the user to a service model when found", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			expect(await service.getUserByEmail("sean@example.com")).toEqual(expectedServiceUser);
		});
	});

	describe("getUserById", () => {
		it("returns null when the user does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getUserById(7)).toBeNull();
		});

		it("maps the user to a service model when found", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			expect(await service.getUserById(7)).toEqual(expectedServiceUser);
		});
	});

	describe("getUsersByEmailOrGoogleId", () => {
		it("maps every returned user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser(),
				repoUser({ id: 8, username: "other" }),
			]);

			const result = await service.getUsersByEmailOrGoogleId("sean@example.com", "g-1");

			expect(result).toHaveLength(2);
			expect(result[1]!.Id).toBe(8);
			expect(userRepository.getUsersByEmailOrGoogleId).toHaveBeenCalledWith("sean@example.com", "g-1");
		});
	});

	describe("getLoginMethods", () => {
		it("reports both methods enabled when google id and password are present", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: "g-1", password: "hash" }));

			expect(await service.getLoginMethods(7)).toEqual({ Google: true, Password: true });
		});

		it("reports both methods disabled when the user is missing", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getLoginMethods(7)).toEqual({ Google: false, Password: false });
		});

		it("reports only the configured method", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: null, password: "hash" }));

			expect(await service.getLoginMethods(7)).toEqual({ Google: false, Password: true });
		});
	});

	describe("createUser", () => {
		it("creates the user and settings with the matched timezone id", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 42, name: "Europe/London" });

			const userId = await service.createUser({
				username: "sean",
				email: "sean@example.com",
				password: "hashed",
				googleId: null,
				emailVerified: false,
				timezone: "Europe/London",
			});

			expect(userId).toBe(99);
			expect(userRepository.createUser).toHaveBeenCalledTimes(1);
			expect(userRepository.createUser).toHaveBeenCalledWith({
				username: "sean",
				email: "sean@example.com",
				password: "hashed",
				google_id: undefined,
				email_verified: false,
			});
			expect(settingsRepository.createSettings).toHaveBeenCalledTimes(1);
			expect(settingsRepository.createSettings).toHaveBeenCalledWith({
				user_id: 99,
				timezone_id: 42,
				entry_fill_type: "end_time",
			});
			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{ user_id: 99, widget_type: "time-activity-today", position: 0, config: null },
			]);
			// All three writes run inside one transaction.
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("falls back to timezone id 155 when the timezone name is unknown", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue(null);

			await service.createUser({
				username: "sean",
				email: "sean@example.com",
				emailVerified: true,
				timezone: "Mars/Olympus",
			});

			expect(settingsRepository.createSettings).toHaveBeenCalledWith({
				user_id: 99,
				timezone_id: 155,
				entry_fill_type: "end_time",
			});
		});
	});

	describe("linkGoogleAccount / unlinkGoogleAccount", () => {
		it("links by setting the google id", async () => {
			vi.mocked(userRepository.updateUserGoogleId).mockResolvedValue(true);

			expect(await service.linkGoogleAccount(7, "g-1")).toBe(true);
			expect(userRepository.updateUserGoogleId).toHaveBeenCalledWith(7, "g-1");
		});

		it("unlinks by nulling the google id", async () => {
			vi.mocked(userRepository.updateUserGoogleId).mockResolvedValue(true);

			expect(await service.unlinkGoogleAccount(7)).toBe(true);
			expect(userRepository.updateUserGoogleId).toHaveBeenCalledWith(7, null);
		});
	});
});
