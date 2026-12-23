<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { initWindow } from './services/state'
onLaunch(initWindow)
</script>
<style>
@import './styles/base.css';
@import './styles/home.css';
@import './styles/inside.css';
@import './styles/quick.css';
</style>
