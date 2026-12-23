<template>
	<div class="w-full max-w-6xl mx-auto px-4 sm:px-6">
		<section class="py-12 md:py-16 space-y-10">
			<div class="max-w-2xl space-y-6">
				<h1 class="text-4xl sm:text-5xl md:text-6xl font-bold text-balance">Take back your time.</h1>
				<p class="text-lg md:text-xl">
					TimeHex is a time tracker built around goals. Log where your hours go, decide how much time each part of
					your life should get, and see how close every day came.
				</p>
				<PublicSignupCta>
					<UButton to="/pricing" size="xl" color="neutral" variant="outline">See pricing</UButton>
				</PublicSignupCta>
				<p class="text-sm text-muted">
					The hosted plan is {{ hostedPlan.price }} a {{ hostedPlan.period }}, with a 30-day money-back guarantee.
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
		</section>

		<section aria-labelledby="home-goals" class="py-12 md:py-16 space-y-8">
			<div class="max-w-2xl space-y-4">
				<h2 id="home-goals" class="text-3xl md:text-4xl font-bold text-balance">A budget for your day, not a timesheet</h2>
				<p class="text-lg">
					A goal covers one or more kinds of time, and says how much of it you want. Ask for at least so much, at
					most so much, or both. A few examples:
				</p>
			</div>
			<ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<li v-for="goal in exampleGoals" :key="goal.name" class="rounded-xl border-4 p-4" :class="goal.border">
					<p class="text-xl font-bold">{{ goal.name }}</p>
					<p>{{ goal.target }}</p>
					<p class="text-sm text-muted">{{ goal.when }}</p>
				</li>
			</ul>
			<div class="grid gap-8 lg:grid-cols-5 lg:items-center">
				<PublicScreenshot
					class="lg:col-span-3"
					name="day-summary"
					alt="The day summary for December 11, 2026: five goals, all met, a goal progress ring at 100% and 9 hours 5 minutes tracked."
					:width="1600"
					:height="1200"
				/>
				<dl class="lg:col-span-2 space-y-5">
					<div v-for="point in goalPoints" :key="point.title">
						<dt class="font-semibold">{{ point.title }}</dt>
						<dd>{{ point.text }}</dd>
					</div>
				</dl>
			</div>
		</section>

		<section aria-labelledby="home-next" class="py-12 md:py-16 grid gap-8 md:grid-cols-2 md:items-center">
			<div class="space-y-4">
				<h2 id="home-next" class="text-3xl md:text-4xl font-bold text-balance">Know what to do with the next half hour</h2>
				<p class="text-lg">
					The What next widget ranks your activities by how much each one would add to today's score, and shows how
					far every goal is from its minimum or maximum. The running timer counts too, so the numbers are about now.
				</p>
			</div>
			<PublicScreenshot
				class="max-w-md w-full md:justify-self-end"
				name="what-next"
				alt="The What next widget: 30 minutes of family time would add 11.54 points to today's goal completion, reading 6.16 and deep work 3.85."
				:width="952"
				:height="1074"
			/>
		</section>

		<section aria-labelledby="home-tracking" class="py-12 md:py-16 space-y-8">
			<div class="max-w-2xl space-y-4">
				<h2 id="home-tracking" class="text-3xl md:text-4xl font-bold text-balance">Made for tracking all of your time</h2>
				<p class="text-lg">
					TimeHex is for people who want an honest picture of the whole day: work, sleep, family, exercise and the
					evening on the sofa. It is not a billing tool, so there are no clients, rates or invoices in the way.
				</p>
			</div>
			<dl class="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
				<div v-for="feature in features" :key="feature.title">
					<dt class="font-semibold">{{ feature.title }}</dt>
					<dd>{{ feature.text }}</dd>
				</div>
			</dl>
		</section>

		<section aria-labelledby="home-ios" class="py-12 md:py-16 space-y-8">
			<div class="max-w-2xl space-y-4">
				<h2 id="home-ios" class="text-3xl md:text-4xl font-bold text-balance">An iPhone app is on the way</h2>
				<p class="text-lg">
					The iOS app uses the same account and the same goals, and adds Home Screen widgets and a Live Activity for
					the running timer. It is still in development and not on the App Store yet. Until then, TimeHex works in
					your phone's browser.
				</p>
			</div>
			<div class="grid gap-6 sm:grid-cols-3 max-w-4xl">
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

		<section aria-labelledby="home-data" class="py-12 md:py-16 max-w-2xl space-y-4">
			<h2 id="home-data" class="text-3xl md:text-4xl font-bold text-balance">Your data stays yours</h2>
			<p class="text-lg">
				Download everything as JSON or CSV whenever you like, read and write it through the API, or delete the
				account and its data from Settings. There are no ads, no tracking scripts, and we never sell your data. The
				<NuxtLink to="/privacy" class="underline underline-offset-2 text-primary rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Privacy Policy</NuxtLink>
				has the details.
			</p>
			<p class="text-lg">
				TimeHex is also built to run on your own server, with Docker Compose and PostgreSQL. The source code isn't
				public yet. When it is, we'll link to it here.
			</p>
		</section>

		<section aria-labelledby="home-start" class="py-12 md:py-16 max-w-2xl space-y-6">
			<h2 id="home-start" class="text-3xl md:text-4xl font-bold text-balance">{{ hostedPlan.price }} a {{ hostedPlan.period }}, everything included</h2>
			<p class="text-lg">
				One hosted plan with every feature. That is about {{ hostedPlan.perMonth }} a month, less than most small
				servers cost to rent.
			</p>
			<PublicSignupCta>
				<UButton to="/pricing" size="xl" color="neutral" variant="outline">Read the pricing details</UButton>
			</PublicSignupCta>
		</section>
	</div>
</template>

<script setup lang="ts">
// The public landing page (#123). Paddle's domain review reads it, so it only
// describes what the app does today, and says so where something isn't out yet
// (the App Store release, the source code).
definePageMeta({
	middleware: "block-guest-route",
	layout: "public",
});

useHead({
	titleTemplate: null,
});

useSeoMeta({
	title: "TimeHex: time tracking built around goals",
	description: "Log where your hours go, set daily goals for the things that matter, and see how close every day came.",
});

// The same goals the sample data in the screenshots uses.
const exampleGoals = [
	{ name: "Focus", target: "At least 4 hours", when: "on weekdays", border: "border-blue-500" },
	{ name: "Move", target: "At least 30 minutes", when: "every day", border: "border-green-500" },
	{ name: "Family time", target: "At least 3 hours", when: "on weekends, 1 hour on weekdays", border: "border-pink-500" },
	{ name: "Less screen", target: "At most 1 hour", when: "on weekdays, 2 hours on weekends", border: "border-red-500" },
];

const goalPoints = [
	{ title: "Targets that fit the week", text: "Use one target for every day, split weekdays from weekends, or set each day on its own." },
	{ title: "One score for the day", text: "Give the goals that matter more a higher weight. Together they make one completion percentage." },
	{ title: "Room for real life", text: "Sick day or holiday? Override a goal for that date and note the reason." },
	{ title: "History that stays true", text: "When you change a goal, past days keep the goal they had." },
];

const features = [
	{ title: "Timer or manual entry", text: "Start a timer and switch activities as you go, or add the time afterwards." },
	{ title: "Fix it later", text: "Adjust or split the running timer, and edit any entry." },
	{ title: "Forgot to stop the timer?", text: "TimeHex reminds you after the hours you choose, and lets you stop it at the right time." },
	{ title: "Tags and search", text: "Tag entries and describe them, then filter your history by date, activity and tag." },
	{ title: "Reports and charts", text: "See totals by day and month, and a heatmap of the hours you spend on what." },
	{ title: "Toggl import", text: "Bring your history along from a Toggl Track CSV export." },
];

const iosScreens = [
	{ name: "ios-track", alt: "The iOS app's Track screen with a running reading timer and today's entries." },
	{ name: "ios-goals", alt: "The iOS app's Goals screen with a progress ring for the day and one for each goal." },
	{ name: "ios-history", alt: "The iOS app's History screen with a calendar coloured by each day's goal completion." },
];
</script>
