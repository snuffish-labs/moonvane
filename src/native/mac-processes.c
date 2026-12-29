// Tells what the user's processes use on macOS (plan PM1), run anew for each reading. `ps` can't: it leaves out what
// ended children used, and its memory counts files the system can drop. `top` can, and takes a second of a core.
//
// Without arguments, first the seconds the computer has been awake, then a line per process: pid, parent, start, seconds
// of a core, the same of its ended children, bytes of memory as Activity Monitor counts them, and the program's file, with
// tabs between. A process of another user can't be read.
//
// With pids, how each was started: its pid and its arguments, each ended by a zero byte, and a line break after the last.

#include <libproc.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/sysctl.h>
#include <unistd.h>

static mach_timebase_info_data_t base;
static double seconds(uint64_t ticks) {
  return (double)ticks * base.numer / base.denom / 1e9;
}

static int list(void) {
  if (mach_timebase_info(&base) != KERN_SUCCESS) return 1;
  printf("%.6f\n", seconds(mach_absolute_time()));
  int most = proc_listallpids(NULL, 0);
  if (most <= 0) return 1;
  // Room for those that start before the second call.
  most += 256;
  pid_t *pids = calloc((size_t)most, sizeof(pid_t));
  if (!pids) return 1;
  int count = proc_listallpids(pids, most * (int)sizeof(pid_t));
  for (int i = 0; i < count; i++) {
    struct proc_bsdinfo info;
    struct rusage_info_v2 use;
    char path[PROC_PIDPATHINFO_MAXSIZE] = "";
    // It ended, or another user's.
    if (proc_pidinfo(pids[i], PROC_PIDTBSDINFO, 0, &info, sizeof info) != (int)sizeof info) continue;
    if (proc_pid_rusage(pids[i], RUSAGE_INFO_V2, (rusage_info_t *)&use) != 0) continue;
    if (proc_pidpath(pids[i], path, sizeof path) <= 0) strlcpy(path, info.pbi_name, sizeof path);
    printf("%d\t%u\t%llu.%06llu\t%.6f\t%.6f\t%llu\t%s\n", pids[i], info.pbi_ppid, info.pbi_start_tvsec,
           info.pbi_start_tvusec, seconds(use.ri_user_time + use.ri_system_time),
           seconds(use.ri_child_user_time + use.ri_child_system_time), use.ri_phys_footprint, path);
  }
  free(pids);
  return 0;
}

// The kernel gives the number of arguments, the program's file, zeros, the arguments and then the environment, which can
// hold secrets: only the arguments are written.
static void started(pid_t pid, char *buffer, size_t size) {
  int name[] = {CTL_KERN, KERN_PROCARGS2, pid};
  int args;
  if (sysctl(name, 3, buffer, &size, NULL, 0) != 0 || size < sizeof args) return;
  memcpy(&args, buffer, sizeof args);
  char *at = buffer + sizeof args, *end = buffer + size;
  while (at < end && *at) at++;
  while (at < end && !*at) at++;
  printf("%d", pid);
  putchar(0);
  for (; args > 0 && at < end; args--) {
    size_t length = strnlen(at, (size_t)(end - at));
    // A process can blank its arguments or make them one, and then what follows is the environment: NAME=value.
    if (*at != '-' && memchr(at, '=', length)) break;
    fwrite(at, 1, length, stdout);
    putchar(0);
    at += length + 1;
  }
  putchar('\n');
}

int main(int count, char **pids) {
  if (count == 1) return list();
  int most;
  size_t size = sizeof most;
  if (sysctl((int[]){CTL_KERN, KERN_ARGMAX}, 2, &most, &size, NULL, 0) != 0) return 1;
  char *buffer = malloc((size_t)most);
  if (!buffer) return 1;
  for (int i = 1; i < count; i++) started(atoi(pids[i]), buffer, (size_t)most);
  free(buffer);
  return 0;
}
