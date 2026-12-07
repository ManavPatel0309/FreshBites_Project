# \# 🍔 FreshBites – Full-Stack Food Ordering Platform

# 

# FreshBites is a full-stack food ordering web application built with React, Redux Toolkit, Node.js, Express.js, and MySQL. It provides customers with an online food ordering experience while offering administrators tools to manage orders, users, food items, payments, wallets, and delivery operations.

# 

# \## 🚀 Features

# 

# \### Customer Features

# \- User registration and login

# \- JWT-based authentication

# \- Browse food menu and product details

# \- Shopping cart management

# \- Checkout and order placement

# \- Wallet balance management

# \- UPI and Razorpay payment integration

# \- Order history and tracking

# 

# \### Admin Features

# \- Admin authentication

# \- Admin dashboard and analytics

# \- User management

# \- Food and menu management

# \- Order management

# \- Rider management and order assignment

# \- Wallet and payment management

# 

# \### Security Features

# \- JWT authentication

# \- Server-side price validation

# \- Admin authorization controls

# \- Password security measures

# \- Payment signature verification

# \- Razorpay webhook security

# \- Duplicate webhook handling

# \- API rate limiting

# 

# \## 🛠️ Technology Stack

# 

# | Category | Technologies |

# |---|---|

# | Frontend | React.js, Redux Toolkit |

# | Routing | React Router |

# | Backend | Node.js, Express.js |

# | Database | MySQL |

# | Authentication | JWT |

# | Payments | Razorpay, UPI |

# | Email | Nodemailer |

# | Security Testing | Manual Code Review, Node.js Test Scripts |

# 

# \## 📂 Project Structure

# 

# ```text

# FreshBites/

# │

# ├── redux/

# │   ├── public/

# │   ├── src/

# │   │   ├── Admin/

# │   │   ├── Router/

# │   │   ├── Rider/

# │   │   └── ...

# │   ├── package.json

# │   └── package-lock.json

# │

# ├── server/

# │   ├── controllers/

# │   ├── routes/

# │   ├── middleware/

# │   ├── server.js

# │   ├── package.json

# │   └── package-lock.json

# │

# └── README.md

# ```

# 

# \## ⚙️ Installation and Setup

# 

# \### 1. Clone the repository

# 

# ```bash

# git clone https://github.com/ManavPatel0309/FreshBites\_Project.git

# cd FreshBites\_Project

# ```

# 

# \### 2. Install backend dependencies

# 

# ```bash

# cd server

# npm install

# ```

# 

# \### 3. Configure backend environment variables

# 

# Create a `.env` file inside the `server` directory.

# 

# Configure the database connection, JWT settings, Razorpay credentials, webhook secret, and other required application settings according to your backend configuration.

# 

# Never commit your `.env` file or expose private credentials.

# 

# \### 4. Start the backend

# 

# ```bash

# npm start

# ```

# 

# \### 5. Install frontend dependencies

# 

# Open another terminal:

# 

# ```bash

# cd redux

# npm install

# ```

# 

# \### 6. Configure frontend environment

# 

# Configure the frontend API base URL using the environment variable expected by your React application.

# 

# \### 7. Start the frontend

# 

# ```bash

# npm start

# ```

# 

# \## 🔐 Security Review

# 

# FreshBites underwent a security-focused code review covering:

# 

# \- Authentication and authorization

# \- Admin access controls

# \- Password security

# \- Server-side price validation

# \- Razorpay payment verification

# \- Webhook signature validation

# \- Duplicate webhook handling

# \- API rate limiting

# \- Dependency vulnerability assessment

# 

# \### Security Testing Scripts

# 

# The backend includes supporting test scripts:

# 

# | Script | Purpose |

# |---|---|

# | `rate-limit-test.js` | Tests API rate limiting |

# | `test-duplicate-webhook.js` | Tests duplicate webhook handling |

# | `test-razorpay-auth.js` | Tests Razorpay API authentication |

# 

# Run these scripts only in an appropriately configured local testing environment.

# 

# \## 📊 Dependency Audit

# 

# The frontend and backend production dependency audits reported zero vulnerabilities at the time of the latest review.

# 

# The project also received dependency cleanup and a successful production build. Development dependency findings remain subject to further review.

# 

# \## 🌐 Live Demo

# 

# \*\*Frontend:\*\* https://fresh-bites-project.vercel.app/

# 

# \*\*Backend:\*\* https://freshbite-backend.vercel.app/

# 

# \## 👨‍💻 Developer

# 

# \*\*Manav Patel\*\*

# 

# \- GitHub: https://github.com/ManavPatel0309

# \- Project Repository: https://github.com/ManavPatel0309/FreshBites\_Project

# 

# \## 📄 License

# 

# This project is available for educational and portfolio purposes. Add a formal license if you intend to grant others specific reuse rights.



