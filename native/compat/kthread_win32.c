#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <process.h>
#include <stdlib.h>
#include <limits.h>
#include <stdint.h>
#include "kthread.h"

/*
 * Native Win32 threads implementation of kthread.h (kt_for and kt_pipeline).
 * Uses _beginthreadex, CRITICAL_SECTION, CONDITION_VARIABLE, and InterlockedExchangeAdd
 * with zero external pthread DLL dependencies.
 */

struct kt_for_t;

typedef struct {
	struct kt_for_t *t;
	volatile LONG i;
} ktf_worker_t;

typedef struct kt_for_t {
	int n_threads;
	long n;
	ktf_worker_t *w;
	void (*func)(void *, long, int);
	void *data;
} kt_for_t;

static inline long steal_work(kt_for_t *t)
{
	int i, min_i = -1;
	long k, min = LONG_MAX;
	for (i = 0; i < t->n_threads; ++i) {
		long cur = t->w[i].i;
		if (min > cur) {
			min = cur;
			min_i = i;
		}
	}
	if (min_i < 0) return -1;
	k = (long)InterlockedExchangeAdd(&t->w[min_i].i, (LONG)t->n_threads);
	return k >= t->n ? -1 : k;
}

static unsigned __stdcall ktf_worker(void *data)
{
	ktf_worker_t *w = (ktf_worker_t *)data;
	long i;
	for (;;) {
		i = (long)InterlockedExchangeAdd(&w->i, (LONG)w->t->n_threads);
		if (i >= w->t->n) break;
		w->t->func(w->t->data, i, (int)(w - w->t->w));
	}
	while ((i = steal_work(w->t)) >= 0)
		w->t->func(w->t->data, i, (int)(w - w->t->w));
	return 0;
}

void kt_for(int n_threads, void (*func)(void *, long, int), void *data, long n)
{
	if (n_threads > 1 && n > 1) {
		int i;
		kt_for_t t;
		HANDLE *tid;
		t.func = func;
		t.data = data;
		t.n_threads = n_threads;
		t.n = n;
		t.w = (ktf_worker_t *)calloc((size_t)n_threads, sizeof(ktf_worker_t));
		tid = (HANDLE *)calloc((size_t)n_threads, sizeof(HANDLE));
		for (i = 0; i < n_threads; ++i) {
			t.w[i].t = &t;
			t.w[i].i = (LONG)i;
		}
		for (i = 0; i < n_threads; ++i)
			tid[i] = (HANDLE)_beginthreadex(NULL, 0, ktf_worker, &t.w[i], 0, NULL);
		for (i = 0; i < n_threads; ++i) {
			if (tid[i]) {
				WaitForSingleObject(tid[i], INFINITE);
				CloseHandle(tid[i]);
			}
		}
		free(tid);
		free(t.w);
	} else {
		long j;
		for (j = 0; j < n; ++j)
			func(data, j, 0);
	}
}

/* kt_pipeline() */

struct ktp_t;

typedef struct {
	struct ktp_t *pl;
	int64_t index;
	int step;
	void *data;
} ktp_worker_t;

typedef struct ktp_t {
	void *shared;
	void *(*func)(void *, int, void *);
	int64_t index;
	int n_workers, n_steps;
	ktp_worker_t *workers;
	CRITICAL_SECTION mutex;
	CONDITION_VARIABLE cv;
} ktp_t;

static unsigned __stdcall ktp_worker(void *data)
{
	ktp_worker_t *w = (ktp_worker_t *)data;
	ktp_t *p = w->pl;
	while (w->step < p->n_steps) {
		EnterCriticalSection(&p->mutex);
		for (;;) {
			int i;
			for (i = 0; i < p->n_workers; ++i) {
				if (w == &p->workers[i]) continue;
				if (p->workers[i].step <= w->step && p->workers[i].index < w->index)
					break;
			}
			if (i == p->n_workers) break;
			SleepConditionVariableCS(&p->cv, &p->mutex, INFINITE);
		}
		LeaveCriticalSection(&p->mutex);

		w->data = p->func(p->shared, w->step, w->step ? w->data : 0);

		EnterCriticalSection(&p->mutex);
		w->step = (w->step == p->n_steps - 1 || w->data) ? (w->step + 1) % p->n_steps : p->n_steps;
		if (w->step == 0) w->index = p->index++;
		WakeAllConditionVariable(&p->cv);
		LeaveCriticalSection(&p->mutex);
	}
	return 0;
}

void kt_pipeline(int n_threads, void *(*func)(void *, int, void *), void *shared_data, int n_steps)
{
	ktp_t aux;
	HANDLE *tid;
	int i;

	if (n_steps < 1) return;
	if (n_threads <= 1) {
		for (;;) {
			void *data = 0;
			int step;
			for (step = 0; step < n_steps; ++step) {
				data = func(shared_data, step, step ? data : 0);
				if (step < n_steps - 1 && data == 0) return;
			}
		}
	}

	aux.n_workers = n_threads;
	aux.n_steps = n_steps;
	aux.func = func;
	aux.shared = shared_data;
	aux.index = 0;
	InitializeCriticalSection(&aux.mutex);
	InitializeConditionVariable(&aux.cv);

	aux.workers = (ktp_worker_t *)calloc((size_t)n_threads, sizeof(ktp_worker_t));
	for (i = 0; i < n_threads; ++i) {
		ktp_worker_t *w = &aux.workers[i];
		w->step = 0;
		w->pl = &aux;
		w->data = 0;
		w->index = aux.index++;
	}

	tid = (HANDLE *)calloc((size_t)n_threads, sizeof(HANDLE));
	for (i = 0; i < n_threads; ++i)
		tid[i] = (HANDLE)_beginthreadex(NULL, 0, ktp_worker, &aux.workers[i], 0, NULL);
	for (i = 0; i < n_threads; ++i) {
		if (tid[i]) {
			WaitForSingleObject(tid[i], INFINITE);
			CloseHandle(tid[i]);
		}
	}
	free(tid);
	free(aux.workers);
	DeleteCriticalSection(&aux.mutex);
}

