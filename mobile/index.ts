// Ordre voulu : boot.ts déclare l'app mobile et le stockage avant que le code commun du web ne se charge.
import './src/boot';
import { registerRootComponent } from 'expo';
import App from './src/App';

registerRootComponent(App);
