#include <stdint.h>
#include "kthread.h"

/*
 * Single-threaded serial implementation of kthread.h for COOP/COEP-free WebAssembly.
 * Matches exact semantics of upstream kthread.c without requiring <pthread.h> or SharedArrayBuffer.
 */

void kt_for(int n_threads, void (*func)(void *, long, int), void *data, long n)
{
	long j;
	(void)n_threads;
	for (j = 0; j < n; ++j)
		func(data, j, 0);
}

void kt_pipeline(int n_threads, void *(*func)(void *, int, void *), void *shared_data, int n_steps)
{
	(void)n_threads;
	if (n_steps < 1) return;
	for (;;) {
		void *data = 0;
		int step;
		for (step = 0; step < n_steps; ++step) {
			data = func(shared_data, step, step ? data : 0);
			if (step < n_steps - 1 && data == 0)
				return;
		}
	}
}

