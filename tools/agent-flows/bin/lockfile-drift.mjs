#!/usr/bin/env node
import path from 'node:path';

import {lockfileDriftHook} from '../lib/lockfileDrift.mjs';

const result = lockfileDriftHook(path.resolve(process.argv[2] ?? process.cwd()));

process.stdout.write(result.stdout);
process.exitCode = result.exitCode;
