<template>
	<div v-if="!marketingPages" class="w-full max-w-2xl mx-auto px-4 sm:px-6 py-24 md:py-40 flex flex-col items-center gap-6 text-center">
		<h1 class="display text-5xl md:text-7xl text-highlighted text-balance">Take back your time.</h1>
		<p class="text-lg md:text-xl">TimeHex is a time tracker built around goals.</p>
		<PublicSignupCta class="justify-center">
			<UButton to="/login" size="xl" color="neutral" variant="outline">Log in</UButton>
		</PublicSignupCta>
	</div>
	<div v-else class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<section class="pt-6 sm:pt-10 md:pt-16 pb-16 md:pb-24">
			<div class="grid gap-x-16 gap-y-4 sm:gap-y-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-end">
				<h1 class="display text-[2.75rem] sm:text-7xl lg:text-8xl text-highlighted text-balance">Take back your time.</h1>
				<div class="space-y-4 sm:space-y-5">
					<p class="text-lg md:text-xl text-pretty">
						TimeHex is a time tracker built around goals. Log where your hours go, decide how much time each part
						of your life should get, and see how close every day came.
					</p>
					<PublicSignupCta>
						<UButton to="/pricing" size="xl" color="neutral" variant="outline">See pricing</UButton>
					</PublicSignupCta>
					<p class="text-sm text-muted">
						{{ hostedPlan.price }} a {{ hostedPlan.period }} once subscriptions open, with a 30-day money-back guarantee. An
						account needs no card.
					</p>
				</div>
			</div>
			<PublicSampleDay class="mt-6 sm:mt-10 md:mt-14" />
		</section>

		<section aria-labelledby="home-goals" class="py-14 md:py-20 border-t border-default space-y-10">
			<div class="grid gap-x-16 gap-y-4 lg:grid-cols-2 items-end">
				<h2 id="home-goals" class="display text-3xl md:text-5xl text-highlighted text-balance">A budget for your day, not a timesheet</h2>
				<p class="text-lg text-pretty">
					A goal covers one or more kinds of time, and says how much of it you want. Ask for at least so much, at
					most so much, or both. Every day is then scored against the goals you set.
				</p>
			</div>
			<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<li v-for="goal in exampleGoals" :key="goal.name" class="rounded-2xl border-4 p-5" :style="{ borderColor: goal.color, backgroundColor: `color-mix(in oklab, ${goal.color} var(--th-tint), transparent)` }">
					<p class="display text-2xl text-highlighted">{{ goal.name }}</p>
					<p class="mt-3 font-semibold">{{ goal.target }}</p>
					<p class="text-muted">{{ goal.when }}</p>
				</li>
			</ul>
			<div class="grid gap-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:items-center">
				<PublicScreenshot
					name="day-summary"
					alt="The day summary for December 23, 2026: a strip of the day in its entries' colors, a score of 81% with 4 of 6 goals met, and 21 hours 55 minutes tracked."
					:width="1600"
					:height="1200"
				/>
				<dl class="space-y-6">
					<div v-for="point in goalPoints" :key="point.title">
						<dt class="display text-lg text-highlighted">{{ point.title }}</dt>
						<dd class="mt-1.5">{{ point.text }}</dd>
					</div>
				</dl>
			</div>
		</section>

		<section aria-labelledby="home-tracking" class="py-14 md:py-20 border-t border-default space-y-10">
			<div class="grid gap-x-16 gap-y-4 lg:grid-cols-2 items-end">
				<h2 id="home-tracking" class="display text-3xl md:text-5xl text-highlighted text-balance">Made for tracking all of your time</h2>
				<p class="text-lg text-pretty">
					TimeHex is for people who want an honest picture of the whole day: work, sleep, family, exercise and the
					evening on the sofa. It is not a billing tool, so there are no clients, rates or invoices in the way.
				</p>
			</div>
			<figure class="space-y-3">
				<PublicScreenshot
					name="month-report"
					alt="The month report: a calendar for December 2026 where each day shows its goal completion percentage and whether each goal was met."
					:width="1600"
					:height="1200"
				/>
				<figcaption class="text-sm text-muted">
					The month report scores every day against your goals. All screenshots show the app with sample data.
				</figcaption>
			</figure>
			<dl class="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
				<div v-for="feature in features" :key="feature.title" class="pl-10">
					<dt class="relative font-bold text-highlighted"><Icon :name="feature.icon" class="absolute -left-10 text-2xl text-primary" aria-hidden="true" />{{ feature.title }}</dt>
					<dd class="mt-1">{{ feature.text }}</dd>
				</div>
			</dl>
		</section>

		<section aria-labelledby="home-ios" class="py-14 md:py-20 border-t border-default grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] items-center">
			<div class="space-y-5">
				<h2 id="home-ios" class="display text-3xl md:text-5xl text-highlighted text-balance">An iPhone app is on the way</h2>
				<p class="text-lg text-pretty">
					The iOS app uses the same account and the same goals, and adds Home Screen widgets and a Live Activity for
					the running timer. It is still in development and not on the App Store yet. Until then, TimeHex works in
					your phone's browser.
				</p>
			</div>
			<div class="grid gap-4 sm:gap-6 sm:grid-cols-3">
				<PublicScreenshot
					v-for="screen in iosScreens"
					:key="screen.name"
					:name="screen.name"
					:alt="screen.alt"
					:width="600"
					:height="1304"
					rounded="rounded-3xl"
					class="max-w-64 w-full mx-auto"
				/>
			</div>
		</section>

		<section aria-labelledby="home-data" class="py-14 md:py-20 border-t border-default grid gap-x-16 gap-y-5 lg:grid-cols-2">
			<h2 id="home-data" class="display text-3xl md:text-5xl text-highlighted text-balance">Your data stays yours</h2>
			<div class="space-y-4 text-lg text-pretty">
				<p>
					Download everything as JSON or CSV whenever you like, read and write it through the API, or delete the
					account and its data from Settings. There are no ads, no tracking scripts, and we never sell your data. The
					<NuxtLink to="/privacy" class="underline underline-offset-2 text-primary rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Privacy Policy</NuxtLink>
					has the details.
				</p>
				<p>
					TimeHex is open source, and you can run it on your own server with Docker Compose and PostgreSQL. The
					<a :href="sourceCodeUrl" rel="noopener" class="underline underline-offset-2 text-primary rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">source code is on GitHub</a>.
				</p>
			</div>
		</section>

		<section aria-labelledby="home-start" class="mb-16 md:mb-24 rounded-3xl bg-primary-800 text-white p-6 sm:p-10 md:p-14">
			<div class="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-end">
				<div class="space-y-4">
					<h2 id="home-start" class="display text-3xl md:text-5xl text-balance">{{ hostedPlan.price }} a {{ hostedPlan.period }}, everything included</h2>
					<p class="text-lg max-w-prose text-white/90">
						One hosted plan with every feature. That is about {{ hostedPlan.perMonth }} a month, less than most small
						servers cost to rent.
					</p>
				</div>
				<div class="flex flex-wrap lg:justify-end gap-3">
					<UButton v-if="loggedIn" to="/dashboard" size="xl" color="neutral" class="bg-white text-primary-900 hover:bg-white/90">Open your dashboard</UButton>
					<UButton v-else-if="signupsOpen" to="/signup" size="xl" color="neutral" class="bg-white text-primary-900 hover:bg-white/90">Create an account</UButton>
					<p v-else class="self-center text-white/90">New sign-ups are closed right now.</p>
					<UButton to="/pricing" size="xl" color="neutral" variant="outline" class="bg-transparent text-white ring-white/60 hover:bg-white/10">Read the pricing details</UButton>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
// The public landing page (#123), or a short welcome while the marketing pages
// are off. Paddle's domain review reads the landing page, so it only describes
// what the app does today, and says so where something isn't out yet (the App
// Store release).
definePageMeta({
	middleware: "block-guest-route",
	layout: "public",
});

const marketingPages = useMarketingPages();
const { loggedIn } = useUserSession();
const signupsOpen = useSignupsOpen();

useHead({
	titleTemplate: null,
});

useSeoMeta({
	title: "TimeHex: time tracking built around goals",
	description: "Log where your hours go, set daily goals for the things that matter, and see how close every day came.",
});

// The goals the sample day above is scored against (PublicSampleDay): keep the two in step.
const exampleGoals = [
	{ name: "Focus", target: "At least 4 hours", when: "on weekdays", color: "#3b82f6" },
	{ name: "Move", target: "At least 30 minutes", when: "every day", color: "#22c55e" },
	{ name: "Family time", target: "At least 3 hours", when: "on weekends, 1 hour on weekdays", color: "#ec4899" },
	{ name: "Less screen", target: "At most 2 hours", when: "on weekdays, 3 hours on weekends", color: "#ef4444" },
];

const goalPoints = [
	{ title: "Targets that fit the week", text: "Use one target for every day, split weekdays from weekends, or set each day on its own." },
	{ title: "One score for the day", text: "Give the goals that matter more a higher weight. Together they make one completion percentage." },
	{ title: "Room for real life", text: "Sick day or holiday? Override a goal for that date and note the reason." },
	{ title: "History that stays true", text: "When you change a goal, past days keep the goal they had." },
];

const features = [
	{ title: "Timer or manual entry", icon: "i-lucide-timer", text: "Start a timer and switch activities as you go, or add the time afterwards." },
	{ title: "Fix it later", icon: "i-lucide-square-pen", text: "Adjust or split the running timer, and edit any entry." },
	{ title: "Forgot to stop the timer?", icon: "i-lucide-bell-ring", text: "TimeHex reminds you after the hours you choose, and lets you stop it at the right time." },
	{ title: "Tags and search", icon: "i-lucide-tag", text: "Tag entries and describe them, then filter your history by date, activity and tag." },
	{ title: "Reports and charts", icon: "i-lucide-chart-column", text: "See totals by day and month, and a heatmap of the hours you spend on what." },
	{ title: "Toggl import", icon: "i-lucide-upload", text: "Bring your history along from a Toggl Track CSV export." },
];

const iosScreens = [
	{ name: "ios-track", alt: "The iOS app's Track screen with a running reading timer and today's entries." },
	{ name: "ios-goals", alt: "The iOS app's Goals screen with a progress ring for the day and one for each goal." },
	{ name: "ios-history", alt: "The iOS app's History screen with a calendar coloured by each day's goal completion." },
];
</script>
