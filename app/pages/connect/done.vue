<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
		</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-circle-check" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-3xl font-bold text-center">Extension Approved</h2>
				</div>
				<div class="flex flex-col gap-4">
					<p>
						The TimeHex extension finishes signing in by itself and closes this tab. If the tab stays open, you can
						close it.
					</p>
					<ClientOnly>
						<UCollapsible v-if="code" class="flex flex-col gap-2">
							<UButton variant="link" color="neutral" class="cursor-pointer self-start p-0" trailing-icon="i-lucide-chevron-down">
								The extension didn't sign in?
							</UButton>
							<template #content>
								<div class="flex flex-col gap-2 text-sm">
									<p>
										Paste this code into the extension's settings page, under <strong>Or paste the sign-in code the
										page shows</strong>, within five minutes. It only works in the browser that asked for it.
									</p>
									<p class="font-semibold">
										Never give this code to anyone, including someone who says they are from TimeHex: it signs
										their extension in to your account.
									</p>
									<UFormField label="Sign-in code">
										<UInput :model-value="code" readonly class="w-full font-mono" @focus="selectAll" />
									</UFormField>
									<UButton class="cursor-pointer self-start" icon="i-lucide-copy" variant="outline" @click="copy">
										{{ copied ? "Copied" : "Copy code" }}
									</UButton>
								</div>
							</template>
						</UCollapsible>
					</ClientOnly>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
// Where /connect sends the tab once the extension is approved. The code and
// the extension's state ride in the fragment (#code=…&state=…), which the
// extension reads from the tab's address and the server never sees. Without
// the PKCE verifier the extension holds, the code is worth nothing, so the
// page can show it for pasting when the automatic hand-over did not happen
// (a browser that does not report the address to extensions). The verifier
// belongs to whoever opened /connect, though: someone who sent the person a
// link of their own holds it, which is why the page warns against handing
// the code over.
definePageMeta({
	layout: "auth",
});

useHead({ title: "Extension Approved" });

const code = ref("");
const copied = ref(false);

onMounted(() => {
	const fragment = new URLSearchParams(window.location.hash.slice(1));
	const value = fragment.get("code") ?? "";
	code.value = /^[A-Za-z0-9_-]{43}$/.test(value) ? value : "";
});

function selectAll(event: FocusEvent) {
	(event.target as HTMLInputElement | null)?.select();
}

async function copy() {
	try {
		await navigator.clipboard.writeText(code.value);
		copied.value = true;
	} catch {
		copied.value = false;
	}
}
</script>
