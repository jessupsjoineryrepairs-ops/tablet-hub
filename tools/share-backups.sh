#!/data/data/com.termux/files/usr/bin/bash
# One-time setup for Syncthing: lets Termux use the tablet's shared storage and makes the HomeHub folder there. From then on
# the hub copies its nightly settings backups and room photos into HomeHub, which Syncthing can sync to a phone or computer.
# In Termux:  bash tablet-hub/tools/share-backups.sh
echo "Android will ask to allow Termux to use files: tap Allow."
termux-setup-storage
for i in $(seq 1 60); do [ -d "$HOME/storage/shared" ] && break; sleep 1; done
if [ ! -d "$HOME/storage/shared" ]; then echo "Termux wasn't allowed to use files. Run this again and tap Allow."; exit 1; fi
mkdir -p "$HOME/storage/shared/HomeHub"
curl -s -o /dev/null --max-time 20 -X POST http://127.0.0.1:8080/api/backups/now
echo "Done. Backups and room photos now go to the HomeHub folder (Internal storage → HomeHub). Point Syncthing at that folder."
