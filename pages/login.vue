<template>
    <div>
        <div>
            <div>
                <input type="email" placeholder="email" v-model="email">
                <input type="password" v-model="password">
            </div>
            <div>
                <button @click="login">Login</button> or 
                <NuxtLink to="/signup">Sign Up</NuxtLink>
            </div>
           
        </div>
    </div>
</template>

<script lang="ts" setup>

const email = ref("")
const password = ref("")

async function login() {
    try {
        await $fetch('/api/auth/login', {
            method: 'POST',
            body: {
                email: email.value,
                password: password.value
            }
            }).then(() => {
                const user = useUserSession().user.value;
                if (user) {
                    navigateTo('/dashboard');
            }
        })

    } catch (error) {
        console.error('Login failed:', error);
    }
}


</script>

<style>

</style>